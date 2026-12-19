// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BODY_TYPES, KINDS, PART_NAMES, REAL_LICENSES, REAL_LIMITS, buildManifest, buildSidecar, checkModel, checkSource, isConvex,
  partNameProblem, realModelId, realSidecarProblems, scaleProblems, slug, vehicleMetaProblems,
} from '../tools/fbx-to-glb/lib.mjs';
import { creditsTable } from '../tools/fbx-to-glb/build-models.mjs';
import { META, WHEELS, lodsFor, meta, realSidecar } from './fixtures/real-model.mjs';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');

const readBack = (s, extra = {}) => s.lods.map((l) => ({
  file: l.file, bytes: l.bytes, sha256: l.sha256, triangles: l.triangles, names: ['body', 'door_fl', 'wheel_fl'], extensions: [l.compression],
  bounds: [[-0.92, 0, -2.11], [0.92, 1.45, 2.11]], textureSizes: [], wheelNodes: s.wheels.map((w) => w.node),
  nodes: [s.id, 'body', 'door_fl', 'headlight_l', ...s.wheels.map((w) => w.node)], ...extra,
}));

test('real vehicle metadata names the vehicle, its stated size, licence, provenance and markings', () => {
  // @verifies AST-15
  assert.deepEqual(vehicleMetaProblems(meta(), { year: 2026 }), []);
  assert.deepEqual(vehicleMetaProblems(meta({ mass: null }), { year: 2026 }), []);
  const cases = [
    [{ make: '' }, /no make/],
    [{ modelYear: 2030 }, /model year 2030/],
    [{ modelYear: '2024' }, /model year/],
    [{ bodyType: 'limousine' }, /body type limousine/],
    [{ dimensions: { ...META.dimensions, wheelbase: undefined } }, /stated wheelbase/],
    [{ dimensions: { ...META.dimensions, length: 420 } }, /over 30 m/],
    [{ mass: 3 }, /kerb mass/],
    [{ license: 'CC-BY-SA-4.0' }, /licence CC-BY-SA-4\.0 is not one of/],
    [{ license: 'CC0-1.0' }, /needs the https address of its source page/],
    [{ licenseUrl: 'http://example.org' }, /licence URL/],
    [{ provenance: 'mine' }, /shorter than 40/],
    [{ markings: undefined }, /markings must say/],
    [{ markings: { removed: false } }, /rights statement/],
    [{ contributor: ' ' }, /no contributor/],
  ];
  for (const [over, want] of cases) assert.match(vehicleMetaProblems(meta(over), { year: 2026 }).join('\n'), want, JSON.stringify(over));
  assert.deepEqual(vehicleMetaProblems(meta({ markings: { removed: false, rights: 'Written permission from the rights holder', rightsUrl: 'https://example.org/permission' } }), { year: 2026 }), []);
  assert.deepEqual(vehicleMetaProblems(meta({ license: 'CC-BY-4.0', licenseUrl: REAL_LICENSES['CC-BY-4.0'].url, sourcePage: 'https://example.org/model' }), { year: 2026 }), []);
  assert.ok(BODY_TYPES.includes('estate') && BODY_TYPES.includes('motorcycle'));
  assert.equal(slug('Éxample  Car-2 '), 'example-car-2');
  assert.equal(realModelId('Make', 'Model Estate', 2024), 'make-model-estate-2024');
});

test('measured size is compared with the stated size within the tolerances', () => {
  // @verifies AST-15
  const stated = META.dimensions;
  assert.deepEqual(scaleProblems(stated, { ...stated }), []);
  // mirrors may add width, roof rails height
  assert.deepEqual(scaleProblems(stated, { ...stated, width: 2.1, height: 1.53 }), []);
  assert.deepEqual(scaleProblems(stated, { ...stated, length: 4.2 + 0.084 }), []);
  assert.match(scaleProblems(stated, { ...stated, length: 4.3 }).join('\n'), /length measures 4\.3 m, stated 4\.2 m/);
  assert.match(scaleProblems(stated, { ...stated, width: 2.25 }).join('\n'), /width measures 2\.25/);
  assert.match(scaleProblems(stated, { ...stated, width: 1.7 }).join('\n'), /width measures 1\.7/);
  assert.match(scaleProblems(stated, { ...stated, height: 1.6 }).join('\n'), /height measures 1\.6/);
  assert.match(scaleProblems(stated, { ...stated, wheelbase: 2.5 }).join('\n'), /wheelbase measures 2\.5/);
  assert.match(scaleProblems(stated, { ...stated, trackRear: undefined }).join('\n'), /measured trackRear is missing/);
  // centimetres read as metres
  assert.match(scaleProblems(stated, { length: 420, width: 180, height: 145, wheelbase: 260, trackFront: 154, trackRear: 154 }).join('\n'), /length measures 420/);
});

test('a real vehicle sidecar carries the metadata and passes the model check', () => {
  // @verifies AST-15
  const s = realSidecar();
  assert.equal(s.name, 'Testmake Testcar (2024)');
  assert.equal(s.license, 'AGPL-3.0-or-later');
  assert.equal(s.creditRequired, true);
  assert.equal(s.source, 'Own work by A. Contributor');
  assert.equal(s.vehicle.make, 'Testmake');
  assert.equal(s.vehicle.mass, 1250);
  assert.equal(s.provenance, META.provenance);
  assert.deepEqual(s.markings, { removed: true });
  assert.match(s.attribution, /Testmake Testcar \(2024\) model by A\. Contributor, licensed AGPL-3\.0-or-later/);
  assert.equal(s.dimensions.wheelbase, 2.6);
  assert.deepEqual(checkModel(s, readBack(s)), []);
  assert.throws(() => buildSidecar({ id: 'x-y-2024', kind: 'sedan', bounds: [[0, 0, 0], [1, 1, 1]], lods: [], vehicle: meta({ make: '' }) }), /vehicle metadata: .*no make/);
  assert.throws(() => buildSidecar({ id: 'x-y-2024', bounds: [[0, 0, 0], [1, 1, 1]], lods: [], vehicle: meta() }), /needs --kind/);
  assert.throws(() => buildSidecar({ id: 'x-y-2024', kind: 'sedan', bounds: [[0, 0, 0], [1, 1, 1]], lods: [], vehicle: meta(), license: { id: 'CC0-1.0' } }), /not with --license/);

  const p = (side, lods = readBack(side)) => checkModel(side, lods).join('\n');
  assert.match(p({ ...s, id: 'other-car-2024' }), /model id other-car-2024 is not testmake-testcar-2024/);
  assert.match(p({ ...s, paint: undefined }), /no paint material/);
  assert.match(p({ ...s, kind: 'pedestrian' }), /not a vehicle kind/);
  assert.match(p({ ...s, wheels: s.wheels.slice(0, 2) }), /2 wheels found; a sedan needs at least 4/);
  assert.match(p({ ...s, vehicle: { ...s.vehicle, dimensions: { ...s.vehicle.dimensions, length: 4.6 } } }), /length measures/);
  // budgets and texture sizes no higher than the kind's
  const big = buildSidecar({ id: 'testmake-testcar-2024', kind: 'sedan', bounds: [[-0.92, 0, -2.11], [0.92, 1.45, 2.11]], wheels: WHEELS, lods: lodsFor([20000, 6000, 1500], [1024, 256, 128]), paint: s.paint, vehicle: meta() });
  assert.match(p(big), /LOD0: budget 20000 is above the sedan budget 8000/);
  assert.match(p(big), /LOD0: texture size 1024 is above the sedan size 512/);
  assert.match(p(s, readBack(s, { bytes: 400 * 1024 })), /over 307200/);
  assert.match(p(s, readBack(s, { nodes: [s.id, 'door_front_left', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] })), /door_front_left uses a reserved part prefix/);
  assert.match(p(s, readBack(s, { names: ['body', 'collision_body'] })), /collision hulls belong in the source file only/);
  // the display name of a real vehicle is metadata, exempt from the name filter
  assert.deepEqual(checkModel({ ...s, name: 'Testmake Brandname (2024)' }, readBack(s)), []);
  const manifest = buildManifest([s]);
  assert.deepEqual(manifest.models[0].vehicle, { make: 'Testmake', model: 'Testcar', modelYear: 2024, bodyType: 'hatchback' });
  assert.match(creditsTable(manifest, { models: [], packs: {} }), /\| sedan \| Testmake Testcar \(2024\) \| vehicles\/models\/testmake-testcar-2024 \| A\. Contributor \| own work \| AGPL-3\.0-or-later \| Testmake Testcar/);
  assert.deepEqual(realSidecarProblems(s), []);
});

test('existing generic and third-party models are checked as before', () => {
  // @verifies AST-15
  const manifest = JSON.parse(read('vehicles/models/index.json'));
  const packIds = new Set(JSON.parse(read('vehicles/models/sources.json')).models.map((m) => m.id));
  for (const m of manifest.models.filter((x) => packIds.has(x.id))) {
    const side = JSON.parse(read(`vehicles/models/${m.sidecar}`));
    assert.equal(side.vehicle, undefined, m.id);
    assert.equal(m.vehicle, undefined, m.id);
  }
  for (const id of packIds) assert.ok(manifest.models.some((m) => m.id === id), id);
});

test('part names: wheels, doors, lights, mirrors, steering wheel and collision hulls', () => {
  // @verifies AST-16
  for (const n of [...Object.values(PART_NAMES).flat(), 'wheel_fl', 'wheel_m1r', 'wheel_rl2', 'collision_body', 'collision_cab_2', 'body', 'glass', 'interior', 'grille']) {
    assert.equal(partNameProblem(n), null, n);
  }
  for (const n of ['door_front', 'headlight_left', 'wheel_front', 'mirror_c', 'collision_', 'collision_Body', 'steering_column', 'bonnet_l', 'fog_f']) {
    assert.ok(partNameProblem(n), n);
  }
  for (const d of ['door_fl', 'door_fr', 'door_rl', 'door_rr', 'tailgate', 'boot', 'bonnet', 'charge_port', 'fuel_flap']) assert.ok(PART_NAMES.doors.includes(d), d);
  for (const l of ['headlight_l', 'taillight_r', 'brake_c', 'indicator_rr', 'reverse_l', 'fog_fl']) assert.ok(PART_NAMES.lights.includes(l), l);
});

test('collision hulls are closed and convex', () => {
  // @verifies AST-16
  const cube = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1];
  const faces = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5];
  assert.equal(isConvex(cube, faces), true);
  // winding does not matter
  const flipped = [];
  for (let i = 0; i < faces.length; i += 3) flipped.push(faces[i], faces[i + 2], faces[i + 1]);
  assert.equal(isConvex(cube, flipped), true);
  // a cube with one corner pushed in is not convex
  const dented = [...cube];
  dented[18] = 0.5; dented[19] = 0.5; dented[20] = 0.5;
  assert.equal(isConvex(dented, faces), false);
  assert.equal(isConvex([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2]), false);
});

test('the source file is glTF 2.0 within limits, with named parts, paint and collision hulls', () => {
  // @verifies AST-16
  const good = {
    version: '2.0', bytes: 2e6, triangles: 120000, extensions: ['KHR_materials_clearcoat', 'KHR_texture_transform'],
    nodes: ['body', 'glass', 'door_fl', 'headlight_l', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'collision_body'],
    materials: ['paint', 'glass', 'tyre'], images: [{ mimeType: 'image/png', width: 2048, height: 2048 }],
    animations: 0, skins: 0, cameras: 0,
    collision: [{ name: 'collision_body', vertices: 8, triangles: 12, convex: true, material: null }],
  };
  assert.deepEqual(checkSource(good), []);
  const p = (over) => checkSource({ ...good, ...over }).join('\n');
  assert.match(p({ version: '1.0' }), /not 2\.0/);
  assert.match(p({ bytes: 30 * 1048576 }), /over 20 MB/);
  assert.match(p({ triangles: REAL_LIMITS.sourceTriangles + 1 }), /triangles, over 300000/);
  assert.match(p({ extensions: ['KHR_materials_pbrSpecularGlossiness'] }), /not an allowed extension/);
  assert.match(p({ extensions: ['KHR_lights_punctual'] }), /not an allowed extension/);
  assert.match(p({ animations: 1 }), /animations/);
  assert.match(p({ cameras: 1 }), /cameras/);
  assert.match(p({ images: [{ mimeType: 'video/mp4', width: 0, height: 0 }] }), /video\/mp4 is not PNG, JPEG or WebP/);
  assert.match(p({ images: [{ mimeType: 'image/jpeg', width: 8192, height: 4096 }] }), /8192x4096 is over 4096/);
  assert.match(p({ nodes: [...good.nodes, 'door_left'] }), /door_left uses a reserved part prefix/);
  assert.match(p({ nodes: [...good.nodes, 'rear_badge'] }), /name filter: rear_badge/);
  assert.match(p({ materials: ['body', 'glass'] }), /no paint material/);
  assert.match(p({ nodes: ['body', 'collision_body'] }), /fewer than two wheel nodes/);
  assert.match(p({ collision: [] }), /no collision_ hull/);
  assert.match(p({ collision: Array.from({ length: 17 }, (_, i) => ({ name: `collision_${i}`, vertices: 8, triangles: 12, convex: true })) }), /17 collision hulls, over 16/);
  assert.match(p({ collision: [{ name: 'collision_body', vertices: 300, triangles: 596, convex: true }] }), /300 vertices, over 255/);
  assert.match(p({ collision: [{ name: 'collision_body', vertices: 8, triangles: 12, convex: false }] }), /not a closed convex hull/);
  assert.match(p({ collision: [{ name: 'collision_body', vertices: 8, triangles: 12, convex: true, material: 'paint' }] }), /no material or one named collision/);
  assert.match(p({ collision: Array.from({ length: 5 }, (_, i) => ({ name: `collision_${i}`, vertices: 250, triangles: 250, convex: true })) }), /1250 triangles, over 1000/);
});

test('the converter takes the vehicle metadata and drops collision hulls from the levels', () => {
  // @verifies AST-16
  const tool = (f) => read(`tools/fbx-to-glb/${f}`);
  assert.match(tool('blender_import.py'), /COLLISION = re\.compile\(r"\^\(UCX\|UBX\|USP\|UCP\|collision\)_"/);
  assert.ok(tool('optimize.mjs').includes("'--vehicle'"));
  assert.ok(tool('convert.mjs').includes("'--vehicle'"));
  assert.match(tool('convert.sh'), /\|--vehicle\)/);
  assert.match(tool('check.mjs'), /source', `\$\{id\}\.glb`/);
  assert.ok(Object.keys(KINDS).filter((k) => KINDS[k].class === 'vehicle').includes('motorcycle'));
});
