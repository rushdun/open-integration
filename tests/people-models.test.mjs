// SPDX-License-Identifier: AGPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url));
const identity = (n) => !n.matrix && !n.translation && !n.rotation && !n.scale;

test('pedestrian models keep their skin and the walking clips, at an adult height in metres, pinned to their source and credited', () => {
  // @verifies AST-28
  const man = JSON.parse(read('people/models/index.json')), src = JSON.parse(read('people/models/sources.json')), credits = read('CREDITS.md').toString();
  assert.equal(man.format, 'drive-people-models');
  assert.equal(man.version, 1);
  assert.deepEqual(man.models.map((m) => m.id), src.models.map((m) => m.id));
  assert.ok(man.models.some((m) => m.figure === 'man') && man.models.some((m) => m.figure === 'woman'), 'men and women');
  for (const m of man.models) {
    const s = src.models.find((x) => x.id === m.id), pack = src.packs[s.pack];
    assert.match(pack.download, /^https:\/\/drive\.google\.com\/drive\/folders\//, m.id);
    assert.equal(pack.files[s.file].sha256, s.sha256, m.id);
    for (const lf of pack.licenseFiles) assert.match(pack.files[lf.file].sha256, /^[0-9a-f]{64}$/, m.id);
    const glb = read(`people/models/${m.file}`);
    assert.equal(createHash('sha256').update(glb).digest('hex'), m.sha256, m.id); assert.equal(glb.length, m.bytes, m.id);
    assert.equal(m.license, pack.license); assert.match(m.license, /^CC0/);
    assert.equal(m.kind, 'pedestrian'); assert.equal(m.class, 'pedestrian');
    const len = glb.readUInt32LE(12), j = JSON.parse(glb.subarray(20, 20 + len).toString());
    assert.equal((j.skins || []).length, 1, `${m.id} skinned`);
    assert.ok(j.extensionsUsed.includes('EXT_meshopt_compression') && !(j.extensionsUsed || []).includes('KHR_mesh_quantization'), `${m.id} compressed, not quantized`);
    // the clips kept, with their durations and, for the moving ones, the ground speed that keeps the feet still
    assert.deepEqual(j.animations.map((a) => a.name).sort(), [...s.animations].sort(), m.id);
    assert.deepEqual(m.animations.map((a) => a.name), s.animations, m.id);
    for (const a of j.animations) {
      const end = Math.max(...a.samplers.map((x) => j.accessors[x.input].max[0]));
      assert.ok(Math.abs(end - m.animations.find((x) => x.name === a.name).duration) < 0.002, `${m.id} ${a.name} duration`);
      for (const ch of a.channels) assert.doesNotMatch(j.nodes[ch.target.node].name, /^(IK|PoleTarget|PT\.|FF)/, `${m.id} helper bone`);
    }
    const speed = (n) => m.animations.find((a) => a.name === n)?.speed;
    assert.ok(speed('Walk') > 0.8 && speed('Walk') < 1.8, `${m.id} walks at ${speed('Walk')} m/s`);
    if (s.animations.includes('Run')) assert.ok(speed('Run') > speed('Walk') && speed('Run') < 5, `${m.id} runs at ${speed('Run')} m/s`);
    // metres in the vertices: the rest pose stands on the ground and its top is the recorded height; the stature
    // (top of the head) is an adult's
    const pos = j.meshes.flatMap((me) => me.primitives.map((p) => j.accessors[p.attributes.POSITION]));
    const top = Math.max(...pos.map((a) => a.max[1])), low = Math.min(...pos.map((a) => a.min[1]));
    assert.ok(Math.abs(top - m.height) < 0.002, `${m.id} height ${m.height}, rest pose top ${top}`);
    assert.ok(Math.abs(low) < 0.002, `${m.id} on the ground (${low})`);
    assert.ok(m.stature >= 1.6 && m.stature <= 1.85, `${m.id} stature ${m.stature}`);
    assert.ok(m.height >= m.stature && m.height < m.stature + 0.2, `${m.id} height ${m.height} over stature ${m.stature}`);
    // renderers bind a skinned mesh to its node's world matrix: the mesh nodes and their parents carry no transform
    const parent = new Map();
    j.nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
    j.nodes.forEach((n, i) => {
      if (n.skin === undefined) return;
      for (let k = i; k !== undefined; k = parent.get(k)) assert.ok(identity(j.nodes[k]), `${m.id}: ${j.nodes[k].name} above a skinned mesh has a transform`);
    });
    for (const name of s.remove || []) assert.ok(!j.nodes.some((n) => n.name === name), `${m.id} still has ${name}`);
    assert.ok(credits.includes(`people/models/${m.id}`) && credits.includes(pack.attribution), `${m.id} credited`);
    const licence = read(`people/models/${m.id}/LICENSE-source.txt`).toString();
    assert.match(licence, /CC0 1\.0 Universal/);
    assert.ok(licence.includes(s.sha256), `${m.id} licence text names the source file`);
  }
});
