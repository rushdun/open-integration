// SPDX-License-Identifier: AGPL-3.0-or-later
// Rushdun open integration - Copyright (C) 2027 Abdul, Hashim. See LICENSE.
//
// Conformance of the Rushdun live protocol v2 schema, its fixtures and its documentation. Both the
// Rushdun app and any host (such as a test bench) run these same fixtures against their own code.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { schema, validate, decodeFrame, encodeFrame, unhex, FORMATS, HEADER_BYTES } from '../tools/protocol/validate.mjs';

const root = new URL('..', import.meta.url).pathname;
const fx = join(root, 'protocol/v2/fixtures');
const load = (dir) => readdirSync(join(fx, dir)).filter((f) => f.endsWith('.json')).sort()
  .map((f) => ({ name: f.replace(/\.json$/, ''), ...JSON.parse(readFileSync(join(fx, dir, f), 'utf8')) }));
const valid = load('valid');
const invalid = load('invalid');
const binary = load('binary');
const sessions = load('sessions');
const messageTypes = schema.oneOf.map((b) => schema.$defs[b.$ref.split('/').pop()].properties.type.const);
const REQUESTS = new Set(['world_load', 'actor_spawn', 'actor_destroy', 'traffic', 'environment', 'sensor_config', 'opendrive_request', 'clock', 'step']);

test('one schema covers every message, with only supported keywords', () => {
  // @verifies PRO-01
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(new Set(messageTypes).size, messageTypes.length, 'each message type appears once');
  for (const b of schema.oneOf) assert.match(b.$ref, /^#\/\$defs\/[a-z_]+$/);
  for (const t of messageTypes) assert.ok(schema.$defs[t], `$defs.${t}`);
  // validate() throws on any keyword it does not implement; run it over every fixture.
  for (const f of [...valid, ...invalid]) validate(f.message);
  const covered = new Set(valid.map((f) => f.message.type));
  for (const t of messageTypes) assert.ok(covered.has(t), `a valid fixture for ${t}`);
});

test('valid fixtures pass and invalid fixtures fail with the expected problem', () => {
  // @verifies PRO-02
  for (const f of valid) assert.deepEqual(validate(f.message), [], `${f.name} should be valid`);
  assert.ok(invalid.length >= 20);
  for (const f of invalid) {
    const errs = validate(f.message);
    assert.ok(errs.length > 0, `${f.name} should be invalid`);
    assert.ok(errs.some((e) => e.includes(f.expect)), `${f.name}: expected "${f.expect}" in ${errs.join('; ')}`);
  }
});

test('Rushdun proves the session with a token in hello; the host never sends one', () => {
  // @verifies PRO-03
  const hello = valid.find((f) => f.name === 'hello-rushdun').message;
  assert.match(hello.token, /^[A-Za-z0-9_-]{32,128}$/);
  const { token, ...noToken } = hello;
  assert.ok(token);
  assert.ok(validate(noToken).some((e) => e.includes('missing "token"')));
  const host = valid.find((f) => f.name === 'hello-host').message;
  assert.ok(!('token' in host));
  const bad = sessions.find((s) => s.name === 'bad-token');
  assert.notEqual(bad.steps[0].message.token, bad.token);
  assert.equal(bad.steps[1].message.code, 'unauthorized');
  assert.ok(!('id' in bad.steps[1].message));
  assert.deepEqual(bad.steps.at(-1), { from: 'host', close: 1008 });
  for (const s of sessions) if (s.steps[0].message?.type === 'hello' && s.name !== 'bad-token') assert.equal(s.steps[0].message.token, s.token);
});

test('control to Rushdun always expires within a second', () => {
  // @verifies PRO-04
  const c = schema.$defs.control;
  assert.ok(c.required.includes('expires_ms'));
  assert.equal(c.properties.expires_ms.minimum, 1);
  assert.equal(c.properties.expires_ms.maximum, 1000);
  const s = sessions.find((x) => x.name === 'control-expiry');
  const ctl = s.steps.find((x) => x.message?.type === 'control').message;
  const states = s.steps.filter((x) => x.message?.type === 'state').map((x) => x.message);
  for (const st of states) {
    const expired = st.t > ctl.expires_ms / 1000 + 1e-9;
    assert.equal(st.control_source, expired ? 'host_expired' : 'host', `state at t=${st.t}`);
  }
  assert.ok(states.at(-1).ego.v < states.at(-2).ego.v, 'the car slows once control lapsed');
});

test('binary sensor frames: the 40-byte header decodes and every broken frame is refused', () => {
  // @verifies PRO-05
  assert.equal(HEADER_BYTES, 40);
  for (const f of binary.filter((b) => b.valid)) {
    const h = decodeFrame(unhex(f.hex));
    const { payload, reserved, ...got } = h;
    assert.equal(reserved, 0);
    assert.deepEqual(got, f.header, f.name);
    assert.equal(payload.length, f.header.payload_bytes);
    const again = encodeFrame({ ...f.header, payload });
    assert.equal(Buffer.from(again).toString('hex'), f.hex.replace(/\s+/g, ''), `${f.name} round trip`);
  }
  const bad = binary.filter((b) => !b.valid);
  assert.ok(bad.length >= 10);
  for (const f of bad) assert.throws(() => decodeFrame(unhex(f.hex)), (e) => e.code === f.error, f.name);
  for (const [format, [kind]] of Object.entries(FORMATS)) assert.ok([1, 2, 3].includes(kind), `format ${format}`);
});

test('lockstep: each step is answered by its outputs and then stepped, at step_id times dt', () => {
  // @verifies PRO-06
  assert.equal(schema.$defs.clock.properties.dt.description.includes('0.05'), true);
  for (const s of sessions.filter((x) => x.steps.some((y) => y.message?.type === 'step'))) {
    let open = null;
    let frames = 0;
    for (const st of s.steps) {
      const m = st.message;
      if (m?.type === 'step') { assert.equal(open, null, `${s.name}: steps do not overlap`); open = m; frames = 0; continue; }
      if (!open) continue;
      if (st.binary) { assert.equal(st.from, 'rushdun'); assert.equal(st.step_id, open.step_id); frames++; continue; }
      if (m?.type === 'state' || m?.type === 'ground_truth') assert.equal(m.step_id, open.step_id, `${s.name}: ${m.type} belongs to its step`);
      if (m?.type === 'stepped') {
        assert.equal(m.id, open.id);
        assert.equal(m.step_id, open.step_id);
        assert.equal(m.frames, frames, `${s.name}: frames counted`);
        assert.ok(Math.abs(m.t - open.step_id * (s.dt ?? 0.05)) < 1e-9, `${s.name}: t of step ${m.step_id}`);
        open = null;
      }
    }
    assert.equal(open, null, `${s.name}: the last step is answered`);
  }
});

test('every request in the sessions is answered once, in order, echoing its id', () => {
  // @verifies PRO-07
  for (const s of sessions) {
    const pending = [];
    for (const st of s.steps) {
      if (st.binary || st.close) continue;
      assert.deepEqual(validate(st.message), [], `${s.name}: ${st.message.type} is valid`);
      const m = st.message;
      if (REQUESTS.has(m.type)) { assert.equal(st.from, 'host', `${s.name}: ${m.type} comes from the host`); pending.push(m.id); }
      if (['ack', 'opendrive', 'stepped'].includes(m.type) || (m.type === 'error' && m.id)) {
        assert.equal(st.from, 'rushdun');
        assert.equal(m.id, pending.shift(), `${s.name}: reply to the oldest open request`);
      }
    }
    assert.deepEqual(pending, [], `${s.name}: nothing left unanswered`);
  }
});

test('roads and worlds carry their map attribution', () => {
  // @verifies PRO-08
  assert.ok(schema.$defs.opendrive.required.includes('attribution'));
  const world = valid.find((f) => f.name === 'ack-world').message;
  assert.match(world.attribution, /OpenStreetMap/);
  assert.match(valid.find((f) => f.name === 'opendrive').message.attribution, /OpenStreetMap/);
});

test('sensors use CARLA blueprint names and attribute names', () => {
  // @verifies PRO-09
  for (const n of schema.$defs.sensor.properties.name.enum) assert.match(n, /^sensor\.(camera|lidar|other)\.[a-z_]+$/);
  for (const a of Object.keys(schema.$defs.sensor_attributes.properties)) assert.match(a, /^[a-z_]+$/);
  for (const k of ['image_size_x', 'fov', 'lens_k', 'lens_kcube', 'lens_circle_falloff', 'channels', 'points_per_second', 'rotation_frequency']) {
    assert.ok(k in schema.$defs.sensor_attributes.properties, k);
  }
});

test('the protocol reference describes every message, field group and binary format', () => {
  // @verifies PRO-10
  const doc = readFileSync(join(root, 'protocol/v2/README.md'), 'utf8');
  for (const t of messageTypes) assert.ok(doc.includes(`\`${t}\``), `README names ${t}`);
  for (const [, , name] of Object.values(FORMATS)) assert.ok(doc.includes(`\`${name}\``), `README names format ${name}`);
  for (const c of schema.$defs.capability.enum) assert.ok(doc.includes(`\`${c}\``), `README names capability ${c}`);
  for (const code of schema.$defs.error.properties.code.enum) assert.ok(doc.includes(`\`${code}\``), `README names error ${code}`);
});
