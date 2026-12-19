// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULTS, PRESETS, LICENSE, planLods, nextRatio, parseList, validateId, deniedNames, isWheelName,
  nameWheels, axleGeometry, buildSidecar, checkModel, formatTable, blenderCandidates, NO_BLENDER,
} from '../tools/fbx-to-glb/lib.mjs';

const tool = (f) => readFileSync(new URL(`../tools/fbx-to-glb/${f}`, import.meta.url), 'utf8');

test('level-of-detail plan follows the triangle and texture budgets', () => {
  // @verifies AST-04
  assert.deepEqual(DEFAULTS.budgets, [20000, 6000, 1500]);
  assert.deepEqual(DEFAULTS.textures, [1024, 512, 256]);
  const plan = planLods(40000);
  assert.deepEqual(plan.map((p) => p.budget), [20000, 6000, 1500]);
  assert.deepEqual(plan.map((p) => p.texture), [1024, 512, 256]);
  assert.deepEqual(plan.map((p) => p.ratio), [0.5, 0.15, 0.0375]);
  // A model already under the budgets still aims at half the triangles per level.
  assert.deepEqual(planLods(1000).map((p) => [p.budget, p.target, p.ratio]), [[20000, 1000, 1], [6000, 500, 0.5], [1500, 250, 0.25]]);
  assert.deepEqual(planLods(1000, DEFAULTS.budgets, DEFAULTS.textures, 1).map((p) => p.ratio), [1, 1, 1]);
  assert.deepEqual(planLods(10000, [8000, 2000, 500], [512, 256, 128]).map((p) => [p.budget, p.ratio, p.texture]), [[8000, 0.8, 512], [2000, 0.2, 256], [500, 0.05, 128]]);
  assert.throws(() => planLods(0), /no triangles/);
  assert.throws(() => planLods(10000, [1000, 2000, 500], [512, 256, 128]), /LOD1 budget/);
  assert.throws(() => planLods(10000, [3000, 2000, 500], [256, 512, 128]), /LOD1 texture/);
  assert.equal(nextRatio(0.5, 900, 1000), 0.5);
  const r = nextRatio(0.5, 2000, 1000);
  assert.ok(r < 0.25 && r > 0.2, String(r));
  assert.deepEqual(parseList('30000, 8000,2000', 3, '--budgets'), [30000, 8000, 2000]);
  assert.throws(() => parseList('30000,8000', 3, '--budgets'), /3 positive whole numbers/);
  assert.throws(() => parseList('30000,-1,2', 3, '--budgets'), /positive/);
  assert.match(formatTable([{ lod: 0, triangles: 19992, budget: 20000, bytes: 120832, texture: 1024 }]), /LOD0\s+19992\s+20000\s+118\.0\s+1024px/);
  assert.match(formatTable([{ lod: 2, triangles: 1420, budget: 1500, bytes: 24166, texture: 0 }]), /LOD2\s+1420\s+1500\s+23\.6\s+none/);
});

test('name filter removes badges, logos, decals and plates', () => {
  // @verifies AST-05
  const names = ['Body_Paint', 'Badge_Front', 'SM_Logo', 'M_Emblem_Chrome', 'Side_Decal', 'BrandStrip', 'License_Plate', 'Glass', 'wheel_fl'];
  assert.deepEqual(deniedNames(names), ['Badge_Front', 'SM_Logo', 'M_Emblem_Chrome', 'Side_Decal', 'BrandStrip', 'License_Plate']);
  assert.deepEqual(deniedNames(names, 'glass'), ['Glass']);
  assert.deepEqual(deniedNames(names, ''), []);
  // The Blender step and the shell entry use the same default filter.
  assert.ok(tool('blender_import.py').includes(`DEFAULT_DENY = r"${DEFAULTS.deny}"`));
  assert.ok(tool('convert.sh').includes(`deny='${DEFAULTS.deny}'`));
  assert.ok(tool('blender_import.py').includes(`DEFAULT_WHEEL = r"${DEFAULTS.wheel}"`));
  // Collision meshes (Unreal's and collision_ hulls) and LOD copies are dropped by name.
  assert.match(tool('blender_import.py'), /COLLISION = re\.compile\(r"\^\(UCX\|UBX\|USP\|UCP\|collision\)_"/);
  for (const n of ['Wheel_Front_Left', 'SM_Tire_FL', 'tyre_rr', 'Rim_02', 'wheel_0']) assert.ok(isWheelName(n), n);
  for (const n of ['SteeringWheel', 'steering_wheel', 'Trim_Chrome', 'Body']) assert.ok(!isWheelName(n), n);
});

test('wheels are named by position in the Rushdun frame', () => {
  // @verifies AST-06
  const four = [
    { key: 'a', centre: [1.05, 0.5, 2.5] }, { key: 'b', centre: [-1.05, 0.5, -2.5] },
    { key: 'c', centre: [1.05, 0.5, -2.5] }, { key: 'd', centre: [-1.05, 0.5, 2.5] },
  ];
  assert.deepEqual(Object.fromEntries(nameWheels(four)), { b: 'wheel_fl', c: 'wheel_fr', d: 'wheel_rl', a: 'wheel_rr' });
  // Three axles with twin rear tyres.
  const six = [
    { key: 1, centre: [-1, 0.5, -3] }, { key: 2, centre: [1, 0.5, -3] },
    { key: 3, centre: [-1, 0.5, 1] }, { key: 4, centre: [1, 0.5, 1.02] },
    { key: 5, centre: [-1.1, 0.5, 2.4] }, { key: 6, centre: [-0.8, 0.5, 2.4] }, { key: 7, centre: [1.1, 0.5, 2.4] },
  ];
  assert.deepEqual([...nameWheels(six).entries()].sort((x, y) => x[0] - y[0]).map((e) => e[1]),
    ['wheel_fl', 'wheel_fr', 'wheel_m1l', 'wheel_m1r', 'wheel_rl', 'wheel_rl2', 'wheel_rr']);
  assert.equal(nameWheels([]).size, 0);
  const geo = axleGeometry([
    { name: 'wheel_fl', centre: [-1.05, 0.5, -2.5], radius: 0.5 }, { name: 'wheel_fr', centre: [1.05, 0.5, -2.5], radius: 0.5 },
    { name: 'wheel_rl', centre: [-1.0, 0.52, 2.5], radius: 0.52 }, { name: 'wheel_rr', centre: [1.0, 0.52, 2.5], radius: 0.52 },
  ]);
  assert.deepEqual(geo, { wheelbase: 5, trackFront: 2.1, trackRear: 2, wheelRadius: 0.51 });
  assert.deepEqual(axleGeometry([]), {});
});

const lodsIn = [0, 1, 2].map((lod) => ({
  lod, budget: DEFAULTS.budgets[lod], texture: DEFAULTS.textures[lod], file: `fire-truck.lod${lod}.glb`,
  triangles: [19000, 5900, 1400][lod], bytes: [120000, 50000, 25000][lod], sha256: 'ab'.repeat(32),
  compression: 'EXT_meshopt_compression', method: 'simplify',
}));
const wheelsIn = [
  { name: 'wheel_fl', centre: [-1.05, 0.5, -2.5], radius: 0.5 }, { name: 'wheel_fr', centre: [1.05, 0.5, -2.5], radius: 0.5 },
  { name: 'wheel_rl', centre: [-1.05, 0.5, 2.5], radius: 0.5 }, { name: 'wheel_rr', centre: [1.05, 0.5, 2.5], radius: 0.5 },
];
const sidecar = () => buildSidecar({ id: 'fire-truck', bounds: [[-1.25, 0, -3.6], [1.25, 3.3, 3.6]], wheels: wheelsIn, lods: lodsIn });

test('sidecar names the source, licence, attribution, size, counts and hashes', () => {
  // @verifies AST-07
  const s = sidecar();
  assert.equal(s.format, 'drive-vehicle-model');
  assert.equal(s.name, 'Fire truck');
  assert.equal(s.source, 'CARLA vehicle.firetruck.actors, exported by the author');
  assert.equal(s.license, 'CC-BY');
  assert.equal(s.license, LICENSE.id);
  assert.match(s.licenseNote, /without a version/);
  assert.match(s.attribution, /CARLA Simulator \(carla\.org.*CC-BY.*converted and reduced by Abdul, Hashim/);
  assert.deepEqual(s.dimensions, { length: 7.2, width: 2.5, height: 3.3, wheelbase: 5, trackFront: 2.1, trackRear: 2.1, wheelRadius: 0.5 });
  assert.deepEqual(s.lods.map((l) => [l.file, l.triangles, l.bytes, l.sha256.length, l.textureSize]), [
    ['fire-truck.lod0.glb', 19000, 120000, 64, 1024], ['fire-truck.lod1.glb', 5900, 50000, 64, 512], ['fire-truck.lod2.glb', 1400, 25000, 64, 256],
  ]);
  assert.deepEqual(Object.values(PRESETS).map((p) => p.name), ['Delivery truck', 'Fire truck', 'Mining truck']);
  assert.deepEqual(Object.values(PRESETS).map((p) => p.blueprint), ['vehicle.carlacola.actors', 'vehicle.firetruck.actors', 'vehicle.miningtruck.miningtruck']);
  for (const p of Object.values(PRESETS)) assert.deepEqual(deniedNames([p.name]), []);
  assert.throws(() => buildSidecar({ id: 'other', bounds: [[0, 0, 0], [1, 1, 1]], lods: [] }), /display name/);
  assert.throws(() => validateId('Fire Truck'), /lower case/);
  assert.equal(buildSidecar({ id: 'other', name: 'Bus', source: 'Own model', bounds: [[0, 0, 0], [1, 1, 1]], lods: [] }).source, 'Own model');
});

test('model check accepts a good model and names each problem', () => {
  // @verifies AST-07
  const s = sidecar();
  const read = s.lods.map((l) => ({
    file: l.file, bytes: l.bytes, sha256: l.sha256, triangles: l.triangles,
    names: ['fire-truck', 'body', 'Body_Paint', ...wheelsIn.map((w) => w.name)],
    extensions: ['EXT_meshopt_compression', 'KHR_mesh_quantization'],
    bounds: [[-1.25, 0, -3.6], [1.25, 3.3, 3.6]], textureSizes: [[l.textureSize, l.textureSize]],
    wheelNodes: wheelsIn.map((w) => w.name),
  }));
  assert.deepEqual(checkModel(s, read), []);
  const bad = structuredClone(read);
  bad[1].triangles = 7000;
  bad[2].extensions = [];
  bad[0].names.push('Badge_Front');
  bad[0].bounds[0][1] = -0.2;
  bad[2].textureSizes = [[512, 512]];
  bad[1].sha256 = 'cd'.repeat(32);
  bad[2].wheelNodes = ['wheel_fl'];
  const p = checkModel(s, bad).join('\n');
  for (const want of [/LOD1: 7000 triangles is over the 6000 budget/, /LOD2: EXT_meshopt_compression is not used/, /LOD0: names match the name filter: Badge_Front/,
    /LOD0: lowest point is -0\.200 m/, /LOD2: texture 512x512 is above 256/, /LOD1: sha256 differs/, /LOD2: wheel node wheel_rr is missing/]) assert.match(p, want);
  const swapped = structuredClone(s);
  swapped.wheels[0].centre[0] = 1.05;
  assert.match(checkModel(swapped, read).join('\n'), /wheel_fl is on the wrong side/);
  const cm = structuredClone(s);
  cm.dimensions.length = 720;
  assert.match(checkModel(cm, read).join('\n'), /outside 1\.\.30 m/);
});

test('Blender is found from BLENDER, PATH or the usual install folders', () => {
  // @verifies AST-08
  const lin = blenderCandidates({ env: { BLENDER: '/x/blender' }, platform: 'linux', pathDirs: ['/usr/local/bin', ''] });
  assert.equal(lin[0], '/x/blender');
  assert.ok(lin.includes('/usr/local/bin/blender') && lin.includes('/snap/bin/blender'));
  const mac = blenderCandidates({ env: {}, platform: 'darwin', pathDirs: [], home: '/Users/a' });
  assert.ok(mac.includes('/Applications/Blender.app/Contents/MacOS/Blender'));
  assert.ok(mac.includes('/Users/a/Applications/Blender.app/Contents/MacOS/Blender'));
  const win = blenderCandidates({ env: { ProgramFiles: 'C:\\Program Files' }, platform: 'win32', pathDirs: [] });
  assert.ok(win.includes('C:\\Program Files\\Blender Foundation\\Blender 5.0\\blender.exe'));
  assert.ok(win.includes('C:\\Program Files\\Blender Foundation\\Blender 4.2\\blender.exe'));
  assert.match(NO_BLENDER, /Blender was not found/);
  assert.match(NO_BLENDER, /BLENDER=/);
  assert.match(tool('convert.sh'), /Blender was not found/);
  assert.match(tool('convert.sh'), /\/Applications\/Blender\.app\/Contents\/MacOS\/Blender/);
});
