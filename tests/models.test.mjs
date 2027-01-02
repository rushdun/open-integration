// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  KINDS, LICENSES, REAL_LICENSES, licenseProblem, buildSidecar, buildManifest, checkModel, creditLine, deniedNames, isPersonKind,
} from '../tools/fbx-to-glb/lib.mjs';
import { checkSources, licenseText, creditsTable, replaceBetween, sparsePaths, fetchArchive, fetchDrive, sha256File, sourceFileUrl } from '../tools/fbx-to-glb/build-models.mjs';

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
    if (pack.archive) assert.match(pack.archive.url, /^https:\/\//, name);
    else if (pack.drive) assert.match(pack.drive.folder, /^https:\/\/drive\.google\.com\/drive\/folders\//, name);
    else assert.match(pack.download, /^https:\/\/github\.com\//, name);
    if (pack.mirror) assert.equal(pack.license, 'CC0-1.0', name);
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

test('packs come from a pinned commit, a sparse checkout of one, a mirror of a CC0 pack or an archive pinned by sha256', () => {
  // @verifies AST-11
  const base = { title: 'T', author: 'A', sourcePage: 'https://a.example/t', license: 'CC0-1.0', licenseFiles: [{ file: 'LICENSE' }], licenseStatement: 'CC0 licensed, credit optional', attribution: 'T by A, CC0', checked: '2026-12-22' };
  const src = (pack, models = []) => ({ format: 'drive-model-sources', version: 1, packs: { p: pack }, models });
  const archive = { url: 'https://a.example/t/pack.zip', sha256: 'a'.repeat(64) };
  assert.deepEqual(checkSources(src({ ...base, archive })), []);
  assert.deepEqual(checkSources(src({ ...base, download: 'https://github.com/a/t', commit: 'f'.repeat(40), sparse: true, mirror: 'A copy kept by B, whose metadata names A and CC0 for each model.' })), []);
  const p = (pack, models) => checkSources(src(pack, models)).join('\n');
  assert.match(p({ ...base, archive: { url: 'http://a.example/pack.zip', sha256: 'a'.repeat(64) } }), /https address of a \.zip/);
  assert.match(p({ ...base, archive: { url: 'https://a.example/pack.exe', sha256: 'a'.repeat(64) } }), /\.zip, \.tar\.gz or \.tgz/);
  assert.match(p({ ...base, archive: { ...archive, sha256: 'abc' } }), /64 lower-case hex/);
  assert.match(p({ ...base, archive, download: 'https://github.com/a/t', commit: 'f'.repeat(40) }), /either archive or download/);
  assert.match(p({ ...base }), /no download[\s\S]*no commit/);
  assert.match(p({ ...base, archive, sparse: true }), /sparse is true or false, for a repository/);
  assert.match(p({ ...base, archive, license: 'CC-BY-4.0', mirror: 'A copy kept by B, whose metadata names A and CC BY.' }), /only CC0-1\.0 packs may come from a mirror/);
  assert.match(p({ ...base, archive, mirror: 'a copy' }), /mirror must say/);
  assert.match(p({ ...base, archive, licenseFiles: [{ file: '../LICENSE' }] }), /not a path inside the pack/);
  assert.match(p({ ...base, archive }, [{ id: 'a-car', name: 'Car', kind: 'sedan', pack: 'p', file: '/etc/car.glb' }]), /a-car: file \/etc\/car\.glb/);
  assert.match(p({ ...base, archive }, [{ id: 'a-car', name: 'Car', kind: 'sedan', pack: 'p', file: 'car.glb', licenseFiles: [{ file: 'x/../../y' }] }]), /licenseFiles must list paths/);
  // a sparse checkout takes the folders of the models and licence files
  const sparse = src({ ...base, licenseFiles: [{ file: 'LICENSE' }, { file: 'docs/credits.md' }] }, [
    { id: 'a', pack: 'p', file: 'files/models/van/model.gltf', licenseFiles: [{ file: 'files/models/van/info.json' }] },
    { id: 'b', pack: 'p', file: 'files/models/bus/model.gltf' }, { id: 'c', pack: 'q', file: 'other/x.glb' },
  ]);
  assert.deepEqual(sparsePaths('p', sparse), ['/LICENSE', '/docs/', '/files/models/bus/', '/files/models/van/']);
  assert.deepEqual(sparsePaths('kenney-car-kit', sources), [...new Set(['/files/creators/kenney/', ...sources.models.filter((m) => m.pack === 'kenney-car-kit').map((m) => `/${m.file.replace(/[^/]+$/, '')}`)])].sort());
  // the licence text names a mirror and adds the model's own licence files
  const text = licenseText({ ...base, download: 'https://github.com/b/copy', commit: 'f'.repeat(40), mirror: 'A copy kept by B, whose metadata names A and CC0.' },
    (f) => ({ LICENSE: 'CC0 text', 'm/info.json': '{"license": 1}' })[f], { licenseFiles: [{ file: 'm/info.json' }] });
  assert.match(text, /Downloaded from: https:\/\/github\.com\/b\/copy at commit f{40}\nMirror: A copy kept by B/);
  assert.match(text, /----- LICENSE -----\nCC0 text[\s\S]*----- m\/info\.json -----\n\{"license": 1\}/);
  assert.match(licenseText({ ...base, archive }, () => 'x'), /Downloaded from: https:\/\/a\.example\/t\/pack\.zip \(sha256 a{64}\)/);
});

test('a Google Drive pack lists every file with its id and sha256, and each download is checked before use', () => {
  // @verifies AST-11
  const work = mkdtempSync(join(tmpdir(), 'drive-test-'));
  try {
    const files = { 'License.txt': 'License:\nCC0 1.0 Universal (CC0 1.0)\n', 'OBJ/Van.obj': 'o Van\n', 'OBJ/Van.mtl': 'newmtl Red\n' };
    const sha = (t) => createHash('sha256').update(t).digest('hex');
    const listed = Object.fromEntries(Object.entries(files).map(([p, t], i) => [p, { id: `file${i}_abcdefghijklmnopqrstu`, sha256: sha(t) }]));
    const pack = { title: 'T', author: 'A', sourcePage: 'https://a.example/t', license: 'CC0-1.0', licenseFiles: [{ file: 'License.txt' }], licenseStatement: 'License CC0, free to use', attribution: 'T by A, CC0', checked: '2027-01-02',
      drive: { folder: 'https://drive.google.com/drive/folders/1abcdefghijklmnop', files: listed } };
    const src = (p, models = []) => ({ format: 'drive-model-sources', version: 1, packs: { p }, models });
    assert.deepEqual(checkSources(src(pack, [{ id: 'a-van', name: 'Van', kind: 'van', pack: 'p', file: 'OBJ/Van.obj' }])), []);
    const p = (over, models) => checkSources(src({ ...pack, ...over }, models)).join('\n');
    assert.match(p({}, [{ id: 'a-bus', name: 'Bus', kind: 'bus', pack: 'p', file: 'OBJ/Bus.obj' }]), /OBJ\/Bus\.obj is not listed in the drive files of p/);
    assert.match(p({ drive: { ...pack.drive, folder: 'https://example.org/folder' } }), /Google Drive folder/);
    assert.match(p({ drive: { ...pack.drive, files: { ...listed, 'x.obj': { id: 'short', sha256: 'abc' } } } }), /x\.obj has no Google Drive file id[\s\S]*x\.obj needs a sha256/);
    assert.match(p({ drive: { ...pack.drive, files: { 'OBJ/Van.obj': listed['OBJ/Van.obj'] } } }), /licence file License\.txt is not listed/);
    assert.match(p({ archive: { url: 'https://a.example/p.zip', sha256: 'a'.repeat(64) } }), /one of drive, archive, or download and commit/);
    assert.match(licenseText(pack, (f) => files[f]), /Downloaded from: https:\/\/drive\.google\.com\/drive\/folders\/1abcdefghijklmnop \(the Google Drive folder linked from the source page; each file pinned by its sha256/);
    assert.equal(sourceFileUrl(pack, 'OBJ/Van.obj'), `https://drive.google.com/file/d/${listed['OBJ/Van.obj'].id}/view`);
    // curl is replaced by writing the listed file's text; a changed file stops the build and is deleted
    const calls = [];
    const runner = (text) => (cmd, args) => { calls.push(args.at(-1)); const id = /id=([\w-]+)/.exec(args.at(-1))[1]; const path = Object.keys(listed).find((k) => listed[k].id === id); writeFileSync(args[args.indexOf('-o') + 1], text(path)); };
    const dir = fetchDrive('p', pack, join(work, 'cache'), { runner: runner((path) => files[path]) });
    assert.equal(calls.length, 3);
    assert.ok(calls.every((u) => u.startsWith('https://drive.usercontent.google.com/download?id=')));
    assert.equal(readFileSync(join(dir, 'OBJ', 'Van.mtl'), 'utf8'), files['OBJ/Van.mtl']);
    assert.equal(fetchDrive('p', pack, join(work, 'cache'), { runner: runner(() => 'other') }), dir, 'a checked download is reused');
    assert.throws(() => fetchDrive('p', pack, join(work, 'cache2'), { runner: runner(() => 'changed') }), /License\.txt has sha256 [0-9a-f]{64}, sources\.json pins/);
    assert.ok(!existsSync(join(work, 'cache2', 'p-' + createHash('sha256').update(JSON.stringify(listed)).digest('hex').slice(0, 12))), 'the mismatched download is deleted');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('an archive pack is checked against its sha256 before it is unpacked', () => {
  // @verifies AST-11
  const work = mkdtempSync(join(tmpdir(), 'archive-test-'));
  try {
    mkdirSync(join(work, 'src', 'Models'), { recursive: true });
    writeFileSync(join(work, 'src', 'License.txt'), 'License: (Creative Commons Zero, CC0)\n');
    writeFileSync(join(work, 'src', 'Models', 'van.glb'), 'glb');
    const tgz = join(work, 'pack.tar.gz');
    assert.equal(spawnSync('tar', ['-czf', tgz, '-C', join(work, 'src'), '.']).status, 0);
    const sha = sha256File(tgz);
    const calls = [];
    // curl is replaced by a copy of the local file; tar runs for real on the checked file
    const runner = (cmd, args) => {
      calls.push(cmd);
      if (cmd === 'curl') { copyFileSync(tgz, args[args.indexOf('-o') + 1]); return; }
      const r = spawnSync(cmd, args);
      if (r.status !== 0) throw new Error(`${cmd} failed`);
    };
    const pack = { archive: { url: 'https://a.example/pack.tar.gz', sha256: sha } };
    const dir = fetchArchive('van-pack', pack, join(work, 'cache'), { runner });
    assert.deepEqual(calls, ['curl', 'tar']);
    assert.equal(readFileSync(join(dir, 'files', 'Models', 'van.glb'), 'utf8'), 'glb');
    assert.equal(fetchArchive('van-pack', pack, join(work, 'cache'), { runner }), dir, 'a checked, unpacked archive is reused');
    assert.deepEqual(calls, ['curl', 'tar']);
    const bad = { archive: { url: 'https://a.example/pack.tar.gz', sha256: 'b'.repeat(64) } };
    assert.throws(() => fetchArchive('bad-pack', bad, join(work, 'cache'), { runner }), /archive sha256 is [0-9a-f]{64}, sources\.json pins b{64}/);
    assert.deepEqual(calls, ['curl', 'tar', 'curl'], 'nothing is unpacked after a mismatch');
    assert.ok(!existsSync(join(work, 'cache', 'bad-pack-bbbbbbbbbbbb')), 'the mismatched download is deleted');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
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
  for (const k of ['sedan', 'suv', 'pickup', 'van', 'truck', 'police', 'taxi', 'ambulance', 'firetruck', 'motorcycle', 'pedestrian']) assert.ok(kinds.has(k), k);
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
