// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.
//
// End-to-end test of the kit's WebSocket server and link status, using the
// test server in ws_server_test.cpp. Needs Node.js 22 or newer.
//
//   node ros-kit/test/ws-client.mjs [path/to/ws_server_test]
//
// 1. A normal client (Node's built-in WebSocket) gets hello, an echo and
//    link messages that say "ok".
// 2. A slow consumer (a raw TCP socket that stops reading) is flooded with
//    frames; its link messages must turn red and report dropped frames.
// 3. Origins outside allowed_origins are refused.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const bin = process.argv[2] || 'build/ws_server_test';
let failures = 0;
const ok = (name) => console.log(`ok   ${name}`);
const fail = (name, err) => { failures++; console.log(`FAIL ${name}: ${err?.message ?? err}`); };

async function startServer(args = []) {
  const child = spawn(bin, ['--serve', '--port', '0', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.on('data', (d) => { if (process.env.VERBOSE) process.stderr.write(d); });
  const port = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/PORT (\d+)/);
      if (m) resolve(Number(m[1]));
    });
    child.on('exit', (code) => reject(new Error(`test server exited with ${code}`)));
    setTimeout(() => reject(new Error('test server did not start')), 5000);
  });
  return { child, port };
}

function checkLinkShape(m) {
  assert.equal(m.type, 'link');
  for (const k of ['t', 'demand_bps', 'sent_bps', 'queue_bytes', 'dropped', 'dropped_total']) assert.equal(typeof m[k], 'number', k);
  assert.ok(m.capacity_bps === null || typeof m.capacity_bps === 'number');
  assert.ok(['ok', 'yellow', 'red'].includes(m.level));
  assert.ok(Array.isArray(m.reasons));
  assert.ok(Array.isArray(m.topics));
  for (const t of m.topics) {
    assert.equal(typeof t.topic, 'string');
    for (const k of ['demand_bps', 'rate_hz', 'dropped']) assert.equal(typeof t[k], 'number', k);
    assert.ok(['ok', 'yellow', 'red'].includes(t.level));
  }
}

// --- 1. normal client ------------------------------------------------------------

async function normalClient(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const inbox = [];
  const waiters = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    inbox.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  };
  const next = (pred, ms = 5000) => {
    const found = inbox.find(pred);
    if (found) { inbox.splice(inbox.indexOf(found), 1); return Promise.resolve(found); }
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      waiters.push(w);
      setTimeout(() => reject(new Error('timed out waiting for a message')), ms);
    });
  };
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('connect failed')); });

  const hello = await next((m) => m.type === 'hello');
  assert.equal(hello.server, 'rushdun_bridge_test');
  ok('normal client: hello received');

  ws.send(JSON.stringify({ type: 'hello', client: 'drive-world', version: 1 }));
  ws.send(JSON.stringify({ type: 'echo', data: { a: 1, s: 'café' } }));
  const echo = await next((m) => m.type === 'echo');
  assert.deepEqual(echo.data, { a: 1, s: 'café' });
  ok('normal client: message sent and echoed back');

  // A light stream: 50 Hz x 1 kB, well within what localhost carries.
  ws.send(JSON.stringify({ type: 'flood', hz: 50, bytes: 1000, seconds: 3.5 }));
  await sleep(3000);
  const link = await next((m) => m.type === 'link' && m.topics.some((t) => t.topic === '/test/flood' && t.rate_hz > 30));
  checkLinkShape(link);
  const topic = link.topics.find((t) => t.topic === '/test/flood');
  assert.equal(link.level, 'ok', JSON.stringify(link));
  assert.equal(link.dropped, 0);
  assert.ok(topic.rate_hz > 35 && topic.rate_hz < 65, `rate_hz ${topic.rate_hz}`);
  assert.ok(link.demand_bps > 250_000 && link.demand_bps < 600_000, `demand_bps ${link.demand_bps}`);
  ok(`normal client: link ok (demand ${Math.round(link.demand_bps / 1000)} kbit/s, ${topic.rate_hz} Hz, queue ${link.queue_bytes} B)`);
  ws.close();
}

// --- raw client helpers ---------------------------------------------------------

function rawConnect(port, origin) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1');
    let buf = Buffer.alloc(0);
    const key = randomBytes(16).toString('base64');
    sock.once('connect', () => {
      sock.write(`GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n${origin ? `Origin: ${origin}\r\n` : ''}\r\n`);
    });
    const onData = (d) => {
      buf = Buffer.concat([buf, d]);
      const end = buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      sock.off('data', onData);
      const status = Number(buf.subarray(0, end).toString().split(' ')[1]);
      resolve({ sock, status, rest: buf.subarray(end + 4) });
    };
    sock.on('data', onData);
    sock.once('error', reject);
  });
}

function sendMasked(sock, text) {
  const payload = Buffer.from(text);
  const mask = randomBytes(4);
  let head;
  if (payload.length < 126) head = Buffer.from([0x81, 0x80 | payload.length]);
  else { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 0x80 | 126; head.writeUInt16BE(payload.length, 2); }
  const body = Buffer.from(payload.map((b, i) => b ^ mask[i % 4]));
  sock.write(Buffer.concat([head, mask, body]));
}

/** Parses unmasked server frames; calls onText for each text message. */
function frameReader(onText) {
  let buf = Buffer.alloc(0);
  return (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 0x0f;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (buf.length < off + len) return;
      const payload = buf.subarray(off, off + len);
      buf = buf.subarray(off + len);
      if (op === 0x1) onText(payload.toString());
    }
  };
}

// --- 2. slow consumer -----------------------------------------------------------

async function slowConsumer(port) {
  const { sock, status, rest } = await rawConnect(port);
  assert.equal(status, 101);
  const links = [];
  let frames = 0;
  const read = frameReader((text) => {
    const m = JSON.parse(text);
    if (m.type === 'link') links.push(m);
    else if (m.type === 'frame') frames++;
  });
  if (rest.length) read(rest);
  sock.on('data', read);

  // Ask for 200 Hz x 20 kB = 4 MB/s, then stop reading for 4 s.
  sendMasked(sock, JSON.stringify({ type: 'flood', hz: 200, bytes: 20000, seconds: 6 }));
  await sleep(100);
  sock.pause();
  await sleep(4000);
  sock.resume();
  await sleep(3500);
  sock.destroy();

  assert.ok(links.length >= 4, `only ${links.length} link messages`);
  links.forEach(checkLinkShape);
  const red = links.find((m) => m.level === 'red');
  assert.ok(red, `no red link message: ${links.map((m) => m.level).join(',')}`);
  assert.ok(links.some((m) => m.dropped > 0), 'no dropped frames reported');
  assert.ok(red.reasons.length > 0);
  const flood = red.topics.find((t) => t.topic === '/test/flood');
  assert.ok(flood, 'red message lists the flooded topic');
  const peakQueue = Math.max(...links.map((m) => m.queue_bytes));
  ok(`slow consumer: levels ${links.map((m) => m.level).join(',')}; ` +
    `red reasons [${red.reasons.join(', ')}], dropped_total ${links.at(-1).dropped_total}, ` +
    `peak queue ${peakQueue} B, capacity ${red.capacity_bps ?? 'unknown'}, ${frames} frames delivered`);
}

// --- 3. origins -----------------------------------------------------------------

async function origins(port) {
  let r = await rawConnect(port, 'https://evil.example');
  r.sock.destroy();
  assert.equal(r.status, 403);
  r = await rawConnect(port, 'https://rushdun.pages.dev');
  r.sock.destroy();
  assert.equal(r.status, 101);
  r = await rawConnect(port, 'http://localhost:8080');
  r.sock.destroy();
  assert.equal(r.status, 101);
  ok('origins: unknown origin refused (403), app and localhost origins accepted');
}

// --- main -----------------------------------------------------------------------

const { child, port } = await startServer(['--max-queue', '262144', '--sndbuf', '65536']);
for (const [name, fn] of [['normal client', normalClient], ['slow consumer', slowConsumer], ['origins', origins]]) {
  try { await fn(port); } catch (e) { fail(name, e); }
}
child.kill('SIGTERM');
console.log(failures ? `${failures} test(s) failed` : 'all tests passed');
process.exit(failures ? 1 : 0);
