// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { model, DIMS, SPIN, shapeBounds, partsBounds } from '../tools/build-aircraft.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../aircraft/${f}`, import.meta.url)));
const near = (a, b, share) => Math.abs(a - b) <= b * share;

test('every aircraft in the index exists and matches its generator', () => {
  // @verifies AST-21
  const idx = read('index.json');
  assert.equal(idx.format, 'drive-aircraft-index');
  assert.equal(idx.version, 1);
  assert.equal(idx.license, 'AGPL-3.0-or-later');
  for (const a of idx.aircraft) {
    assert.deepEqual(read(a.file), JSON.parse(JSON.stringify(model(a.id))), a.id);
    assert.equal(a.class, DIMS[a.id].class);
    assert.equal(a.label, DIMS[a.id].label);
  }
  assert.deepEqual(idx.aircraft.map((a) => a.id).sort(), ['airliner', 'drone', 'heli', 'plane']);
  assert.deepEqual(Object.keys(DIMS).sort(), ['airliner', 'drone', 'heli', 'plane']);
});

test('aircraft follow the drive-vehicle format with discs, stay within their dimensions and rest on the ground', () => {
  // @verifies AST-22
  const mats = new Set(['paint', 'glass', 'cargo', 'trim', 'tire', 'headlamp', 'taillamp']);
  const classes = new Set(['drone', 'plane', 'heli', 'airliner']);
  for (const id of Object.keys(DIMS)) {
    const m = read(`${id}.json`);
    assert.equal(m.format, 'drive-vehicle'); assert.equal(m.version, 1);
    assert.equal(m.license, 'AGPL-3.0-or-later');
    assert.ok(classes.has(m.class), m.class);
    assert.match(m.frame, /metres; origin on the ground at the body centre; x right, y up, forward is -z/);
    const { length: l, width: w, height: h } = m.dimensions;
    for (const p of m.parts) {
      assert.ok(mats.has(p.material), `${id} ${p.material}`);
      if (p.spin !== undefined) {
        assert.ok(SPIN.includes(p.spin), `${id} spin ${p.spin}`);
        assert.ok(p.shapes.every((s) => s.disc), `${id}: a spinning part holds only discs`);
      }
      for (const s of p.shapes) {
        const kinds = ['box', 'taper', 'wheel', 'disc'].filter((k) => s[k]);
        assert.equal(kinds.length, 1, `${id} ${JSON.stringify(s)}`);
        assert.equal(s.at.length, 3);
        if (s.disc) {
          assert.equal(s.disc.length, 2);
          assert.ok(s.disc[0] > 0 && s.disc[1] > 0);
          if (s.axis !== undefined) assert.ok(['x', 'z'].includes(s.axis), `${id} axis ${s.axis}`);
        } else assert.equal(s.axis, undefined, `${id}: only discs have an axis`);
        const [[x0, y0, z0], [x1, y1, z1]] = shapeBounds(s);
        assert.ok(x0 >= -w / 2 - 1e-6 && x1 <= w / 2 + 1e-6 && y0 >= -1e-6 && y1 <= h + 1e-6 && z0 >= -l / 2 - 1e-6 && z1 <= l / 2 + 1e-6, `${id} ${JSON.stringify(s)}`);
      }
    }
    assert.ok(m.parts.some((p) => p.tint && p.material === 'paint'), `${id} needs a paint part`);
    const [min, max] = partsBounds(m.parts);
    assert.ok(Math.abs(min[1]) < 1e-6, `${id} rests on the ground`);
    assert.ok(Math.abs(min[0] + max[0]) < 1e-6, `${id} is centred on x = 0`);
    assert.ok(Math.abs(min[2] + max[2]) < 2e-3, `${id} is centred on z = 0`);
  }
  // sizes as asked
  const d = (id) => read(`${id}.json`).dimensions;
  assert.ok(near(d('drone').width, 0.5, 0.05));
  assert.ok(near(d('plane').width, 11, 0.05) && near(d('plane').length, 8, 0.05));
  assert.ok(near(d('heli').rotorDiameter, 10, 0.05) && near(d('heli').width, 10, 0.05));
  assert.ok(near(d('airliner').width, 36, 0.05) && near(d('airliner').length, 38, 0.05));
  // what each one is made of
  const discs = (id, spin) => read(`${id}.json`).parts.filter((p) => p.spin === spin).flatMap((p) => p.shapes);
  assert.equal(discs('drone', 'rotor').length, 4);
  assert.ok(discs('drone', 'rotor').every((s) => !s.axis));
  assert.deepEqual(discs('plane', 'prop').map((s) => s.axis), ['z']);
  const plane = read('plane.json');
  const tyres = plane.parts.filter((p) => p.material === 'tire').flatMap((p) => p.shapes);
  assert.equal(tyres.length, 3, 'tricycle gear');
  assert.equal(tyres.filter((s) => s.at[0] === 0 && s.at[2] < 0).length, 1, 'one nose wheel ahead of the mains');
  assert.ok(near(plane.dimensions.height, 2.8, 0.15));
  const heli = discs('heli', 'rotor');
  assert.deepEqual(heli.map((s) => s.axis || 'y').sort(), ['x', 'y'], 'main rotor and tail rotor');
  const skids = read('heli.json').parts.filter((p) => p.material === 'trim').flatMap((p) => p.shapes).filter((s) => s.box && s.at[1] === 0 && s.box[2] > 2);
  assert.equal(skids.length, 2, 'two skids');
  assert.ok(read('airliner.json').parts.every((p) => !p.spin));
  // the disc's extent follows its axis
  assert.deepEqual(shapeBounds({ disc: [1, 0.1], at: [0, 2, 0] }), [[-1, 1.95, -1], [1, 2.05, 1]]);
  assert.deepEqual(shapeBounds({ disc: [1, 0.1], at: [0, 2, 0], axis: 'z' }), [[-1, 1, -0.05], [1, 3, 0.05]]);
  assert.deepEqual(shapeBounds({ disc: [1, 0.1], at: [0, 2, 0], axis: 'x' }), [[-0.05, 1, -1], [0.05, 3, 1]]);
  assert.throws(() => shapeBounds({ cone: [1, 1], at: [0, 0, 0] }), /unknown shape/);
  // the README documents the disc and spin
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /`disc` is `\[radius, thickness\]`/);
  assert.match(readme, /`"spin": "rotor"` or `"spin": "prop"`/);
});
