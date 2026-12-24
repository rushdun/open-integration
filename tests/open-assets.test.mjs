// SPDX-License-Identifier: AGPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { polyHavenFiles, entry } from '../tools/open-assets/fetch.mjs';

const S = JSON.parse(readFileSync(new URL('../tools/open-assets/sources.json', import.meta.url), 'utf8'));
const credits = readFileSync(new URL('../CREDITS.md', import.meta.url), 'utf8');

test('every open texture source names its page, an allowed licence and its credit, and CREDITS.md credits it', () => {
  // @verifies AST-26
  const allowed = /^(CC0-1\.0|CC-BY-4\.0|NASA media .*|US government work.*)$/;
  for (const g of S.groups) {
    assert.match(g.licence, allowed, g.provider);
    assert.ok(g.credit && g.page.startsWith('https://') && (g.dir.startsWith('textures/') || g.dir === 'landmarks'), g.provider);
    assert.ok(credits.includes(g.provider), `CREDITS.md names ${g.provider}`);
    for (const it of g.items) assert.ok(it.id && (it.url ? it.url.startsWith('https://') : g.polyhaven || (g.model3dmr && Number.isInteger(it.model) && it.height_m > 0)), `${g.provider} ${it.id}`);
  }
});

test('Poly Haven maps come from its files API at the asked resolution; index entries carry size and SHA-256', () => {
  // @verifies AST-26
  const api = { Diffuse: { '1k': { jpg: { url: 'https://dl.polyhaven.org/a_diff_1k.jpg' } }, '2k': { jpg: { url: 'x' } } }, nor_gl: { '1k': { png: { url: 'https://dl.polyhaven.org/a_nor_gl_1k.png' } } } };
  assert.deepEqual(polyHavenFiles(api, '1k', { Diffuse: 'color', nor_gl: 'normal', Rough: 'roughness' }), { color: 'https://dl.polyhaven.org/a_diff_1k.jpg', normal: 'https://dl.polyhaven.org/a_nor_gl_1k.png' });
  const e = entry('a.jpg', Buffer.from('abc'), { licence: 'CC0-1.0' });
  assert.equal(e.bytes, 3); assert.equal(e.sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'); assert.equal(e.licence, 'CC0-1.0');
});

test('landmarks: three levels within 60k, 15k and 3k triangles and 3 MB, never more than the source has', async () => {
  // @verifies AST-27
  const { lodTargets, LANDMARK_BUDGETS, LANDMARK_MAX_BYTES } = await import('../tools/open-assets/landmark.mjs');
  assert.deepEqual([...LANDMARK_BUDGETS], [60000, 15000, 3000]); assert.equal(LANDMARK_MAX_BYTES, 3 * 1024 * 1024);
  assert.deepEqual(lodTargets(10000), [10000, 10000, 3000]);
  const g = S.groups.find((x) => x.dir === 'landmarks'), e = g.items.find((x) => x.id === 'eiffel-tower');
  assert.equal(g.licence, 'CC0-1.0'); assert.match(g.credit, /n42k/); assert.equal(e.model, 4); assert.equal(e.wikidata, 'Q243');
  assert.ok(credits.includes('Eiffel Tower'));
});

test('the landmark builder stands a model on the ground, centred, and keeps every level within its budget', async () => {
  // @verifies AST-27
  const { createRequire } = await import('node:module');
  const req = createRequire(new URL('../tools/fbx-to-glb/package.json', import.meta.url));
  const core = await import(req.resolve('@gltf-transform/core'));
  const { buildLandmark } = await import('../tools/open-assets/landmark.mjs');
  // a 40 x 40 grid of quads (3,200 triangles), 10 m wide, lifted 5 m and moved 100 m east
  const doc = new core.Document(), buf = doc.createBuffer(), N = 40, pos = [], idx = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pos.push(100 + (i / N) * 10, 5 + Math.sin(i / 3) * Math.cos(j / 4), (j / N) * 10);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
  const prim = doc.createPrimitive().setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf)).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf));
  doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(prim)));
  const glb = await new core.NodeIO().writeBinary(doc);
  const out = await buildLandmark(glb, { budgets: [3200, 800, 200] });
  assert.equal(out.source, 3200);
  assert.deepEqual(out.levels.map((l) => l.triangles <= [3200, 800, 200][l.lod]), [true, true, true]);
  assert.ok(Math.abs(out.size[0] - 10) < 1e-3 && Math.abs(out.size[2] - 10) < 1e-3);
  const back = await new core.NodeIO().registerExtensions((await import(req.resolve('@gltf-transform/extensions'))).ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': (await import(req.resolve('meshoptimizer'))).MeshoptDecoder }).readBinary(new Uint8Array(out.levels[0].bytes));
  const fn = await import(req.resolve('@gltf-transform/functions')), b = fn.getBounds(back.getRoot().listScenes()[0]);
  assert.ok(Math.abs(b.min[1]) < 0.05 && Math.abs(b.min[0] + 5) < 0.05 && Math.abs(b.max[2] - 5) < 0.05, 'on the ground, centred');
});

test('the landmark builder widens three-byte colours to floats so meshopt can compress them', async () => {
  // @verifies AST-27
  const { createRequire } = await import('node:module');
  const req = createRequire(new URL('../tools/fbx-to-glb/package.json', import.meta.url));
  const core = await import(req.resolve('@gltf-transform/core'));
  const { buildLandmark, widenAttributes } = await import('../tools/open-assets/landmark.mjs');
  const doc = new core.Document(), buf = doc.createBuffer();
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0])).setBuffer(buf))
    .setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255])).setNormalized(true).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2, 1, 3, 2])).setBuffer(buf));
  doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(prim)));
  const glb = await new core.NodeIO().writeBinary(doc);
  const out = await buildLandmark(glb, { budgets: [2, 2, 2] });
  assert.equal(out.levels.length, 3);
  const d2 = new core.Document(), b2 = d2.createBuffer(), c = d2.createAccessor().setType('VEC3').setArray(new Uint8Array([255, 0, 128])).setNormalized(true).setBuffer(b2);
  d2.createMesh().addPrimitive(d2.createPrimitive().setAttribute('COLOR_0', c));
  assert.equal(widenAttributes(d2), 1);
  assert.ok(c.getArray() instanceof Float32Array && Math.abs(c.getArray()[0] - 1) < 1e-6 && Math.abs(c.getArray()[2] - 128 / 255) < 1e-3);
});
