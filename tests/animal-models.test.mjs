// SPDX-License-Identifier: AGPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url));
test('animal models keep their skin and the animations the apps use, pinned to their source and credited', () => {
  // @verifies AST-26
  const man = JSON.parse(read('animals/models/index.json')), src = JSON.parse(read('animals/models/sources.json')), credits = read('CREDITS.md').toString();
  assert.equal(man.format, 'drive-animal-models');
  for (const m of man.models) {
    const s = src.models.find((x) => x.id === m.id), pack = src.packs[s.pack];
    const glb = read(`animals/models/${m.file}`);
    assert.equal(createHash('sha256').update(glb).digest('hex'), m.sha256); assert.equal(glb.length, m.bytes);
    assert.match(s.sha256, /^[0-9a-f]{64}$/); assert.equal(m.license, pack.license); assert.ok(/^CC0|^CC BY/.test(m.license));
    const len = glb.readUInt32LE(12), j = JSON.parse(glb.subarray(20, 20 + len).toString());
    assert.equal((j.skins || []).length, 1, 'skinned');
    assert.deepEqual(j.animations.map((a) => a.name).sort(), [...s.animations].sort());
    for (const a of j.animations) for (const ch of a.channels) assert.doesNotMatch(j.nodes[ch.target.node].name, /^(IK|PoleTarget|FF)/);
    assert.ok(j.extensionsUsed.includes('EXT_meshopt_compression') && !j.extensionsUsed.includes('KHR_mesh_quantization'), 'compressed, not quantized');
    const pos = j.accessors[j.meshes[0].primitives[0].attributes.POSITION];
    assert.ok(Math.abs(pos.max[1] - s.sourceUnits.height) < 0.01, 'rest pose in the source units');
    assert.ok(credits.includes(`animals/models/${m.id}`) && credits.includes(pack.attribution));
    assert.match(read(`animals/models/${m.id}/LICENSE-source.txt`).toString(), /CC0 1\.0/);
  }
});
