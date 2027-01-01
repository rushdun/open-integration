#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Rushdun open integration - Copyright (C) 2027 Abdul, Hashim. See LICENSE.
//
// Checks Rushdun live protocol v2 messages against protocol/v2/rushdun-live.schema.json, and
// decodes the 40-byte header of binary sensor frames (protocol/v2/README.md). No dependencies:
// the validator covers exactly the JSON Schema 2020-12 keywords the schema uses and refuses any
// other keyword, so nothing in the schema is silently ignored.
//
// Usage: node tools/protocol/validate.mjs <message.json | frame.bin> ...
//   A .json file holds one message, or {"message": {...}} as the fixtures do. Exit 1 on any error.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const schemaPath = join(here, '../../protocol/v2/rushdun-live.schema.json');
export const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));

const ANNOTATIONS = new Set(['$schema', '$id', 'title', 'description', '$comment', '$defs']);
const KEYWORDS = new Set(['type', 'const', 'enum', 'properties', 'required', 'additionalProperties', 'items', 'minItems',
  'maxItems', 'uniqueItems', 'minimum', 'maximum', 'exclusiveMinimum', 'minLength', 'maxLength', 'pattern', '$ref',
  'oneOf', 'anyOf', 'not', 'if', 'then', 'else']);

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
}
const typeMatches = (want, v) => want === typeOf(v) || (want === 'number' && typeOf(v) === 'integer');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function resolve(ref, root) {
  if (!ref.startsWith('#/')) throw new Error(`unsupported $ref ${ref}`);
  let node = root;
  for (const part of ref.slice(2).split('/')) {
    node = node?.[part];
    if (node === undefined) throw new Error(`unresolved $ref ${ref}`);
  }
  return node;
}

// The branch a message's "type" selects among oneOf entries that fix "type" with a const, so an
// error names the fields of that message rather than "matches none of 22 branches".
function discriminated(branches, v, root) {
  if (typeOf(v) !== 'object' || typeof v.type !== 'string') return null;
  const all = branches.map((b) => (b.$ref ? resolve(b.$ref, root) : b));
  if (!all.every((b) => b.properties?.type?.const !== undefined)) return null;
  return all.find((b) => b.properties.type.const === v.type) ?? 'none';
}

// Returns a list of "path: problem" strings; empty when v is valid.
export function validate(v, s = schema, root = schema, path = '$') {
  const errs = [];
  const err = (m) => errs.push(`${path}: ${m}`);
  for (const k of Object.keys(s)) if (!KEYWORDS.has(k) && !ANNOTATIONS.has(k)) throw new Error(`schema keyword "${k}" at ${path} is not supported`);
  if (s.$ref) errs.push(...validate(v, resolve(s.$ref, root), root, path));
  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? s.type : [s.type];
    if (!types.some((t) => typeMatches(t, v))) { err(`expected ${types.join(' or ')}, got ${typeOf(v)}`); return errs; }
  }
  if ('const' in s && !same(s.const, v)) err(`must be ${JSON.stringify(s.const)}`);
  if (s.enum && !s.enum.some((e) => same(e, v))) err(`must be one of ${s.enum.join(', ')}`);
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) err('must be finite');
    if (s.minimum !== undefined && v < s.minimum) err(`below minimum ${s.minimum}`);
    if (s.maximum !== undefined && v > s.maximum) err(`above maximum ${s.maximum}`);
    if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) err(`must be above ${s.exclusiveMinimum}`);
  }
  if (typeof v === 'string') {
    const n = [...v].length;
    if (s.minLength !== undefined && n < s.minLength) err(`shorter than ${s.minLength}`);
    if (s.maxLength !== undefined && n > s.maxLength) err(`longer than ${s.maxLength}`);
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) err(`does not match ${s.pattern}`);
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) err(`fewer than ${s.minItems} items`);
    if (s.maxItems !== undefined && v.length > s.maxItems) err(`more than ${s.maxItems} items`);
    if (s.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) err('items are not unique');
    if (s.items) v.forEach((x, i) => errs.push(...validate(x, s.items, root, `${path}[${i}]`)));
  }
  if (typeOf(v) === 'object') {
    for (const r of s.required ?? []) if (!(r in v)) err(`missing "${r}"`);
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && k in s.properties) errs.push(...validate(x, s.properties[k], root, `${path}.${k}`));
      else if (s.additionalProperties === false) err(`unknown field "${k}"`);
      else if (typeof s.additionalProperties === 'object') errs.push(...validate(x, s.additionalProperties, root, `${path}.${k}`));
    }
  }
  if (s.oneOf) {
    const pick = discriminated(s.oneOf, v, root);
    if (pick === 'none') err(`unknown message type "${v.type}"`);
    else if (pick) errs.push(...validate(v, pick, root, path));
    else {
      const ok = s.oneOf.filter((b) => validate(v, b, root, path).length === 0).length;
      if (ok !== 1) err(ok === 0 ? 'matches none of the allowed forms' : 'matches more than one allowed form');
    }
  }
  if (s.anyOf && !s.anyOf.some((b) => validate(v, b, root, path).length === 0)) err('matches none of the allowed forms');
  if (s.not && validate(v, s.not, root, path).length === 0) err('matches a form that is not allowed');
  if (s.if) {
    const branch = validate(v, s.if, root, path).length === 0 ? s.then : s.else;
    if (branch) errs.push(...validate(v, branch, root, path));
  }
  return errs;
}

// The capability a message belongs to. After the handshake either side sends only messages whose
// capability is in the host's hello (the set both use); hello, ack, error, bye and state need none.
export const CAPABILITY_OF = {
  world_load: 'world', actor_spawn: 'actors', actor_update: 'actors', actor_destroy: 'actors', traffic: 'traffic',
  environment: 'environment', live_env: 'live_env', sensor_config: 'sensors', ground_truth: 'ground_truth',
  opendrive_request: 'opendrive', opendrive: 'opendrive', control: 'control', clock: 'lockstep', step: 'lockstep',
  stepped: 'lockstep', frame: 'mirror', fleet: 'mirror', link: 'link',
};

// Capability problems in a recorded session ({steps: [{from, message | binary | close}]}); empty
// when every message after the hellos belongs to a capability both sides agreed on. A session
// without the two hellos (a fragment) is not checked.
export function sessionCapabilityErrors(session) {
  const steps = session.steps ?? [];
  const rd = steps.find((s) => s.message?.type === 'hello' && s.message.role === 'rushdun')?.message;
  const host = steps.find((s) => s.message?.type === 'hello' && s.message.role === 'host')?.message;
  if (!rd || !host) return [];
  const errs = [];
  const agreed = new Set(host.capabilities);
  for (const c of agreed) if (!rd.capabilities.includes(c)) errs.push(`host agreed to "${c}", which Rushdun did not offer`);
  steps.forEach((s, i) => {
    const cap = s.binary ? 'binary_frames' : CAPABILITY_OF[s.message?.type];
    if (cap && !agreed.has(cap)) errs.push(`step ${i} (${s.binary ? 'binary frame' : s.message.type}) needs capability "${cap}", which the host's hello does not list`);
  });
  return errs;
}

// Binary sensor frame header, little-endian, 40 bytes; payload follows.
export const HEADER_BYTES = 40;
export const MAX_PAYLOAD_BYTES = 64 * 1024 * 1024;
export const KIND = { image: 1, points: 2, radar: 3 };
// format -> [kind, bytes per pixel or point (0: compressed, any size)]
export const FORMATS = {
  1: [KIND.image, 4, 'bgra8'],
  2: [KIND.image, 3, 'rgb8'],
  3: [KIND.image, 4, 'depth_f32'],
  4: [KIND.image, 1, 'label_u8'],
  16: [KIND.image, 0, 'jpeg'],
  17: [KIND.image, 0, 'png'],
  32: [KIND.points, 16, 'xyzi_f32'],
  33: [KIND.points, 24, 'xyz_cos_idx_tag'],
  48: [KIND.radar, 16, 'vel_az_alt_depth_f32'],
};

export class FrameError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function decodeFrame(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (buf.length < HEADER_BYTES) throw new FrameError('short', `frame of ${buf.length} bytes is shorter than the ${HEADER_BYTES}-byte header`);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  if (magic !== 'RDF2') throw new FrameError('magic', `magic is ${JSON.stringify(magic)}, not "RDF2"`);
  const h = {
    version: buf[4], kind: buf[5], format: buf[6], flags: buf[7],
    sensor_id: dv.getUint16(8, true), reserved: dv.getUint16(10, true), seq: dv.getUint32(12, true),
    t: dv.getFloat64(16, true), step_id: dv.getUint32(24, true),
    width: dv.getUint32(28, true), height: dv.getUint32(32, true), payload_bytes: dv.getUint32(36, true),
  };
  if (h.version !== 1) throw new FrameError('version', `header version ${h.version} is not 1`);
  const fmt = FORMATS[h.format];
  if (!fmt || fmt[0] !== h.kind) throw new FrameError('format', `format ${h.format} does not belong to kind ${h.kind}`);
  if ((h.flags & ~1) !== 0 || h.reserved !== 0) throw new FrameError('reserved', 'reserved bits are set');
  if (h.sensor_id === 0) throw new FrameError('sensor', 'sensor_id 0 is not allowed');
  if (!Number.isFinite(h.t) || h.t < 0) throw new FrameError('time', `t ${h.t} is not a finite time`);
  if (((h.flags & 1) === 1) !== (h.step_id !== 0)) throw new FrameError('step', 'the lockstep flag and step_id disagree');
  if (h.payload_bytes > MAX_PAYLOAD_BYTES) throw new FrameError('size', `payload of ${h.payload_bytes} bytes is over the limit`);
  if (h.payload_bytes !== buf.length - HEADER_BYTES) throw new FrameError('size', `header says ${h.payload_bytes} payload bytes, frame carries ${buf.length - HEADER_BYTES}`);
  const [, unit, name] = fmt;
  if (h.kind === KIND.image) {
    if (h.width === 0 || h.height === 0) throw new FrameError('shape', 'image width and height must not be 0');
    if (unit === 0 ? h.payload_bytes === 0 : h.payload_bytes !== h.width * h.height * unit) throw new FrameError('size', `payload does not fit a ${h.width}x${h.height} ${name} image`);
  } else {
    if (h.height !== 0) throw new FrameError('shape', 'height must be 0 for points and radar');
    if (h.payload_bytes !== h.width * unit) throw new FrameError('size', `payload does not fit ${h.width} ${name} points`);
  }
  return { ...h, format_name: name, payload: buf.subarray(HEADER_BYTES) };
}

export function encodeFrame({ kind, format, sensor_id, seq = 0, t = 0, step_id = 0, width, height = 0, payload }) {
  const p = payload ?? new Uint8Array(0);
  const buf = new Uint8Array(HEADER_BYTES + p.length);
  const dv = new DataView(buf.buffer);
  buf.set([0x52, 0x44, 0x46, 0x32, 1, kind, format, step_id ? 1 : 0]);
  dv.setUint16(8, sensor_id, true);
  dv.setUint32(12, seq, true);
  dv.setFloat64(16, t, true);
  dv.setUint32(24, step_id, true);
  dv.setUint32(28, width, true);
  dv.setUint32(32, height, true);
  dv.setUint32(36, p.length, true);
  buf.set(p, HEADER_BYTES);
  return buf;
}

export const hex = (buf) => Buffer.from(buf).toString('hex');
export const unhex = (s) => new Uint8Array(Buffer.from(s.replace(/\s+/g, ''), 'hex'));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let bad = 0;
  for (const file of process.argv.slice(2)) {
    try {
      if (file.endsWith('.bin')) {
        const h = decodeFrame(readFileSync(file));
        console.log(`${file}: ok, ${h.format_name} from sensor ${h.sensor_id} at t=${h.t}`);
      } else {
        const j = JSON.parse(readFileSync(file, 'utf8'));
        const errs = validate(j.message ?? j);
        if (errs.length) { bad++; console.error(`${file}:\n  ${errs.join('\n  ')}`); } else console.log(`${file}: ok`);
      }
    } catch (e) { bad++; console.error(`${file}: ${e.message}`); }
  }
  process.exitCode = bad ? 1 : 0;
}
