// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { model, DIMS } from '../tools/build-vehicles.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../vehicles/${f}`, import.meta.url)));

test('every model in the index exists and matches its generator', () => {
  // @verifies AST-01
  const idx = read('index.json');
  assert.equal(idx.format, 'drive-vehicle-index');
  for (const v of idx.vehicles) assert.deepEqual(read(v.file), JSON.parse(JSON.stringify(model(v.id))));
  assert.deepEqual(idx.vehicles.map((v) => v.id).sort(), Object.keys(DIMS).sort());
});

test('models follow the drive-vehicle schema and stay within their dimensions', () => {
  // @verifies AST-02
  const mats = new Set(['paint', 'glass', 'cargo', 'trim', 'tire', 'headlamp', 'taillamp']);
  for (const id of Object.keys(DIMS)) {
    const m = read(`${id}.json`);
    assert.equal(m.format, 'drive-vehicle'); assert.equal(m.version, 1);
    const { length: l, width: w, height: h } = m.dimensions;
    for (const p of m.parts) {
      assert.ok(mats.has(p.material), p.material);
      for (const s of p.shapes) {
        const kinds = ['box', 'taper', 'wheel'].filter((k) => s[k]);
        assert.equal(kinds.length, 1);
        assert.equal(s.at.length, 3);
        const [x, y, z] = s.at;
        const [sw, sh, sd] = s.box || s.taper || [s.wheel[1], s.wheel[0] * 2, s.wheel[0] * 2];
        const yb = s.wheel ? y - s.wheel[0] : y;
        assert.ok(Math.abs(x) + sw / 2 <= w / 2 + 0.03 && yb >= -1e-6 && yb + sh <= h + 0.03 && Math.abs(z) + sd / 2 <= l / 2 + 0.06, `${id} ${JSON.stringify(s)}`);
      }
    }
    assert.ok(m.parts.some((p) => p.tint), `${id} needs a paint part`);
  }
});
