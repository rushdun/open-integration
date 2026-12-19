// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  KINDS, LICENSES, REAL_LICENSES, licenseProblem, buildSidecar, buildManifest, checkModel, creditLine, deniedNames, isPersonKind,
} from '../tools/fbx-to-glb/lib.mjs';
import { checkSources, licenseText, creditsTable, replaceBetween } from '../tools/fbx-to-glb/build-models.mjs';

const root = new URL('..', import.meta.url).pathname;
const models = join(root, 'vehicles', 'models');
const read = (p) => readFileSync(join(root, p), 'utf8');
const sources = JSON.parse(read('vehicles/models/sources.json'));
const manifest = JSON.parse(read('vehicles/models/index.json'));
const tool = (f) => read(`tools/fbx-to-glb/${f}`);

test('only licences that allow changes and redistribution without share-alike terms', () => {
  // @verifies AST-11
  assert.equal(licenseProblem('CC0-1.0'), null);
  assert.equal(licenseProblem('CC-BY-4.0'), null);
  assert.equal(licenseProblem('CC-BY-3.0'), null);
  for (const bad of ['CC-BY-NC-4.0', 'CC-BY-ND-4.0', 'CC-BY-SA-4.0', 'CC-BY-NC-SA-3.0', 'GPL-3.0', 'Royalty-free', '']) assert.ok(licenseProblem(bad), bad);
  assert.equal(LICENSES['CC0-1.0'].credit, false);
  assert.equal(LICENSES['CC-BY-4.0'].credit, true);
  assert.deepEqual(checkSources(sources), []);
  const bad = structuredClone(sources);
  bad.packs[Object.keys(bad.packs)[0]].license = 'CC-BY-NC-4.0';
  bad.packs[Object.keys(bad.packs)[0]].commit = 'main';
  bad.models.push({ ...bad.models[0] });
  bad.models.push({ id: 'x-1', name: 'X', kind: 'tram', pack: 'nowhere', file: 'a.glb' });
  const p = checkSources(bad).join('\n');
  for (const want of [/non-commercial/, /full sha/, /listed twice/, /unknown pack nowhere/, /unknown kind tram/]) assert.match(p, want);
});

test('each source pack names its author page, licence statement, check date and commit', () => {
  // @verifies AST-11
  for (const [name, pack] of Object.entries(sources.packs)) {
    assert.match(pack.sourcePage, /^https:\/\//, name);
    assert.match(pack.download, /^https:\/\/github\.com\//, name);
    assert.match(pack.checked, /^\d{4}-\d{2}-\d{2}$/, name);
    assert.ok(pack.licenseStatement.length > 20, name);
    assert.deepEqual(deniedNames([pack.title]), [], name);
  }
  const pack = { title: 'T', author: 'A', sourcePage: 'https://a.example/t', download: 'https://github.com/a/t', commit: 'f'.repeat(40), license: 'CC0-1.0', checked: '2026-12-19', licenseStatement: 'CC0 licensed', licenseFiles: [{ file: 'LICENSE' }, { file: 'README.md', from: '## License', to: '## Next' }] };
  const files = { LICENSE: 'Full text', 'README.md': '# T\nintro\n## License\nAssets are CC0.\n## Next\nmore' };
  const text = licenseText(pack, (f) => files[f]);
  assert.match(text, /T by A/);
  assert.match(text, /commit f{40}/);
  assert.match(text, /----- LICENSE -----\nFull text/);
  assert.match(text, /## License\nAssets are CC0\./);
  assert.doesNotMatch(text, /more/);
  assert.throws(() => licenseText({ ...pack, licenseFiles: [{ file: 'README.md', from: '## Missing' }] }, (f) => files[f]), /not found/);
});

test('every listed model is built, within its budgets, with its licence text kept beside it', () => {
  // @verifies AST-12
  assert.equal(manifest.format, 'drive-vehicle-models');
  // real vehicle models (docs/real-vehicle-models.md) are not in sources.json
  assert.deepEqual(manifest.models.filter((m) => !m.vehicle).map((m) => m.id).sort(), sources.models.map((m) => m.id).sort());
  for (const m of manifest.models) {
    const side = JSON.parse(read(`vehicles/models/${m.sidecar}`));
    if (m.vehicle) {
      assert.ok(REAL_LICENSES[side.license], m.id);
      assert.match(read(`vehicles/models/${m.id}/LICENSE.txt`), new RegExp(side.license.replace(/[.-]/g, '\\$&')), m.id);
    } else {
      const lp = licenseProblem(side.license);
      assert.equal(lp, null, m.id);
      assert.ok(existsSync(join(models, m.id, 'LICENSE-source.txt')), `${m.id} licence text`);
      assert.match(read(`vehicles/models/${m.id}/LICENSE-source.txt`), new RegExp(side.license === 'CC0-1.0' ? 'CC0' : 'CC-By 4\\.0|CC-BY-4\\.0'), m.id);
    }
    assert.equal(m.files.length, 3, m.id);
    const lods = side.lods.map((l, i) => {
      const bytes = readFileSync(join(models, m.files[i]));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), l.sha256, `${m.id} LOD${i} hash`);
      assert.ok(l.triangles <= l.budget, `${m.id} LOD${i} budget`);
      assert.ok(bytes.length < 300 * 1024, `${m.id} LOD${i} is ${bytes.length} bytes`);
      return { file: l.file, bytes: bytes.length, sha256: l.sha256, triangles: l.triangles, names: [], extensions: [l.compression], bounds: [[0, 0, 0], [1, 1, 1]], textureSizes: [], wheelNodes: side.wheels.map((w) => w.node) };
    });
    assert.deepEqual(checkModel(side, lods), [], m.id);
    assert.ok(KINDS[m.kind], m.id);
    assert.equal(m.class, KINDS[m.kind].class);
    assert.deepEqual(deniedNames(m.vehicle ? [m.id] : [m.name, m.id]), [], m.id);
  }
  // one model at least for these kinds
  const kinds = new Set(manifest.models.map((m) => m.kind));
  for (const k of ['sedan', 'suv', 'pickup', 'police', 'motorcycle', 'pedestrian']) assert.ok(kinds.has(k), k);
});

test('the manifest lists files, size, wheels, paint and credit per model', () => {
  // @verifies AST-12
  const lods = [0, 1, 2].map((lod) => ({ lod, budget: 8000, file: `a-car.lod${lod}.glb`, triangles: 1000 - lod, bytes: 1000, sha256: 'ab'.repeat(32), texture: 256, compression: 'EXT_meshopt_compression', method: 'none' }));
  const lic = { id: 'CC0-1.0', author: 'An Author', sourcePage: 'https://a.example/pack', checked: '2026-12-19' };
  const s = buildSidecar({ id: 'a-car', name: 'Car', kind: 'sedan', license: lic, bounds: [[-0.9, 0, -2.3], [0.9, 1.4, 2.3]], wheels: [{ name: 'wheel_fl', centre: [-0.8, 0.3, -1.4], radius: 0.3 }], lods, paint: { material: 'paint', colour: [0.1, 0.2, 0.3], shade: true } });
  assert.equal(s.license, 'CC0-1.0');
  assert.equal(s.creditRequired, false);
  assert.equal(s.licenseUrl, LICENSES['CC0-1.0'].url);
  assert.equal(s.class, 'vehicle');
  assert.match(s.attribution, /Car by An Author \(https:\/\/a\.example\/pack\), CC0-1\.0; no credit required/);
  const m = buildManifest([s]);
  assert.deepEqual(m.models[0].files, ['a-car/a-car.lod0.glb', 'a-car/a-car.lod1.glb', 'a-car/a-car.lod2.glb']);
  assert.deepEqual(m.models[0].wheels, [{ node: 'wheel_fl', radius: 0.3 }]);
  assert.equal(m.models[0].paint.material, 'paint');
  assert.equal(m.models[0].creditRequired, false);
  assert.throws(() => buildManifest([{ ...s, kind: undefined }]), /no kind/);
  assert.throws(() => buildSidecar({ id: 'b', name: 'B', kind: 'sedan', license: { ...lic, id: 'CC-BY-NC-4.0' }, bounds: [[0, 0, 0], [1, 1, 1]], lods: [] }), /non-commercial/);
  assert.throws(() => buildSidecar({ id: 'b', name: 'B', kind: 'sedan', license: { ...lic, checked: 'today' }, bounds: [[0, 0, 0], [1, 1, 1]], lods: [] }), /YYYY-MM-DD/);
  assert.throws(() => buildSidecar({ id: 'b', name: 'B', kind: 'tram', license: lic, bounds: [[0, 0, 0], [1, 1, 1]], lods: [] }), /kind "tram"/);
  assert.match(creditLine({ name: 'P', author: 'Q', license: 'CC-BY-4.0', sourcePage: 'https://q.example' }), /P by Q \(https:\/\/q\.example\), licensed CC-BY-4\.0 \(https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/\)/);
  // a person is allowed to be wider than long, and is checked against a person's height
  assert.ok(isPersonKind('pedestrian') && isPersonKind('child') && !isPersonKind('sedan'));
  const person = { ...buildSidecar({ id: 'p', name: 'Person', kind: 'pedestrian', license: lic, bounds: [[-0.3, 0, -0.2], [0.3, 1.75, 0.2]], lods }) };
  assert.doesNotMatch(checkModel(person, []).join('\n'), /width|outside/);
  person.dimensions.height = 3;
  assert.match(checkModel(person, []).join('\n'), /outside 0\.8\.\.2\.2 m for a person/);
});

test('CREDITS.md carries the generated credits table, with CC BY wording in full', () => {
  // @verifies AST-13
  const credits = read('CREDITS.md');
  const table = creditsTable(manifest, sources);
  assert.ok(credits.includes(table), 'CREDITS.md is up to date; run node tools/fbx-to-glb/build-models.mjs --index-only');
  for (const m of manifest.models) {
    if (m.creditRequired) assert.ok(credits.includes(m.attribution), m.id);
    else assert.match(credits, new RegExp(`CC0, no credit required; thanks to ${m.author}`));
  }
  assert.match(read('README.md'), /each keeps its own licence/i);
  assert.equal(replaceBetween('a<!-- s -->old<!-- e -->b', '<!-- s -->', '<!-- e -->', 'new'), 'a<!-- s -->\nnew\n<!-- e -->b');
  assert.throws(() => replaceBetween('abc', '<!-- s -->', '<!-- e -->', 'x'), /markers/);
});

test('the pipeline reads FBX, glTF, GLB and OBJ and can fit, pose and paint', () => {
  // @verifies AST-14
  const b = tool('blender_import.py');
  for (const op of ['import_scene.fbx', 'import_scene.gltf', 'wm.obj_import']) assert.ok(b.includes(op), op);
  for (const opt of ['--pose', '--fit', '--length', '--height', '--paint']) {
    assert.ok(b.includes(`"${opt}"`), `blender ${opt}`);
    assert.ok(tool('convert.mjs').includes(`'${opt}'`), `convert.mjs ${opt}`);
    assert.ok(tool('convert.sh').includes(opt), `convert.sh ${opt}`);
  }
  for (const opt of ['--kind', '--license', '--author', '--source-page', '--attribution', '--checked', '--lod-step']) {
    assert.ok(tool('optimize.mjs').includes(`'${opt}'`), `optimize ${opt}`);
    assert.ok(tool('convert.mjs').includes(`'${opt}'`), `convert.mjs ${opt}`);
  }
  assert.match(tool('README.md'), /glTF, GLB or OBJ/);
});
