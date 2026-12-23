// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  KINDS, LICENSES, licenseProblem, buildSidecar, buildManifest, checkModel, creditLine, deniedNames, isAircraftKind, pickPass,
} from '../tools/fbx-to-glb/lib.mjs';
import { checkSources, creditsTable, creditMarkers, sourceFileUrl } from '../tools/fbx-to-glb/build-models.mjs';
import { parsePrepArgs } from '../tools/fbx-to-glb/prep-lib.mjs';

const root = new URL('..', import.meta.url).pathname;
const tools = join(root, 'tools', 'fbx-to-glb');
const dir = join(root, 'aircraft', 'models');
const read = (p) => readFileSync(join(root, p), 'utf8');
const sources = JSON.parse(read('aircraft/models/sources.json'));
const manifest = JSON.parse(read('aircraft/models/index.json'));
const NASA_COMMIT = '11ebb4ee043715aefbba6aeec8a61746fad67fa7';
const NOTE = 'NASA describes its 3D resources as free and without copyright; no NASA logo kept and no endorsement implied';

// The JSON chunk of a glb file.
function glbJson(bytes) {
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, 'glTF magic');
  const len = bytes.readUInt32LE(12);
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a, 'JSON chunk');
  return JSON.parse(bytes.subarray(20, 20 + len).toString('utf8'));
}

test('aircraft models are built in the vehicle manifest format, pinned to their source, within their budgets', () => {
  // @verifies AST-23
  assert.equal(manifest.format, 'drive-vehicle-models');
  assert.equal(manifest.version, 1);
  assert.deepEqual(checkSources(sources), []);
  assert.deepEqual(manifest.models.map((m) => m.id).sort(), sources.models.map((m) => m.id).sort());
  assert.ok(manifest.models.some((m) => m.id === 'nasa-x57'));
  for (const m of manifest.models) {
    const entry = sources.models.find((x) => x.id === m.id);
    const pack = sources.packs[entry.pack];
    const side = JSON.parse(read(`aircraft/models/${m.sidecar}`));
    assert.equal(side.format, 'drive-vehicle-model');
    assert.ok(isAircraftKind(m.kind), m.id);
    assert.equal(m.class, 'aircraft');
    assert.equal(side.class, 'aircraft');
    assert.equal(m.files.length, 3, m.id);
    let total = 0;
    const lods = side.lods.map((l, i) => {
      const bytes = readFileSync(join(dir, m.files[i]));
      const sha = createHash('sha256').update(bytes).digest('hex');
      assert.equal(sha, l.sha256, `${m.id} LOD${i} hash`);
      assert.equal(m.sha256[i], sha, `${m.id} LOD${i} manifest hash`);
      assert.equal(m.bytes[i], bytes.length);
      assert.ok(l.triangles <= l.budget && l.budget <= KINDS[m.kind].budgets[i], `${m.id} LOD${i} budget`);
      assert.ok(bytes.length < 300 * 1024, `${m.id} LOD${i} is ${bytes.length} bytes`);
      total += bytes.length;
      return { file: l.file, bytes: bytes.length, sha256: sha, triangles: l.triangles, names: [], extensions: [l.compression], bounds: [[0, 0, 0], [1, 1, 1]], textureSizes: [], wheelNodes: [] };
    });
    assert.ok(total < 1.5 * 1024 * 1024, `${m.id} levels together are ${total} bytes`);
    assert.deepEqual(checkModel(side, lods), [], m.id);
    // the source file at its pinned commit
    assert.match(pack.commit, /^[0-9a-f]{40}$/);
    assert.match(entry.sha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(m.sourceFile, { path: entry.file, url: sourceFileUrl(pack, entry.file), sha256: entry.sha256 });
    assert.ok(m.sourceFile.url.includes(`/${pack.commit}/`), m.id);
    assert.ok(existsSync(join(dir, m.id, 'LICENSE-source.txt')), `${m.id} licence text`);
    assert.deepEqual(deniedNames([m.name, m.id]), [], m.id);
  }
  const x57 = manifest.models.find((m) => m.id === 'nasa-x57');
  assert.equal(x57.kind, 'plane');
  assert.equal(x57.name, 'X-57 Maxwell');
  assert.equal(x57.sourceFile.url, `https://raw.githubusercontent.com/nasa/NASA-3D-Resources/${NASA_COMMIT}/3D%20Models/X-57/X-57.glb`);
  assert.equal(x57.sourceFile.sha256, 'f7e36ef23425ab2aae808a2f19883b8d52a5c8b46fb7d92deb3449431f04333a');
  // X-57 Maxwell: about 9.6 m wing with a cruise propeller at each tip, about 8.7 m long
  assert.ok(x57.dimensions.width > 10 && x57.dimensions.width < 11.5, `span ${x57.dimensions.width}`);
  assert.ok(x57.dimensions.length > 8 && x57.dimensions.length < 9.5, `length ${x57.dimensions.length}`);
  assert.ok(x57.dimensions.height > 1.8 && x57.dimensions.height < 3, `height ${x57.dimensions.height}`);
  assert.deepEqual(x57.wheels, []);
  // the build: nose along -x, inches to metres, the export's tilt ignored, levels chained
  assert.deepEqual(sources.models.find((m) => m.id === 'nasa-x57').options, ['--forward', '-x', '--scale', '0.0254', '--no-root-transform', '--chain']);
  assert.match(read('README.md'), /aircraft\/models\//);
});

test('aircraft kinds, their budgets and size checks; manifest hashes, source file and licence note', () => {
  // @verifies AST-23
  for (const [k, like] of [['drone', 'motorcycle'], ['plane', 'sedan'], ['heli', 'sedan'], ['airliner', 'truck']]) {
    assert.equal(KINDS[k].class, 'aircraft', k);
    assert.deepEqual(KINDS[k].budgets, KINDS[like].budgets, k);
    assert.deepEqual(KINDS[k].textures, KINDS[like].textures, k);
    assert.ok(isAircraftKind(k));
  }
  assert.ok(!isAircraftKind('sedan') && !isAircraftKind('pedestrian') && !isAircraftKind('tram'));
  const lods = [0, 1, 2].map((lod) => ({ lod, budget: KINDS.plane.budgets[lod], file: `a-plane.lod${lod}.glb`, triangles: 1000 - lod, bytes: 1000, sha256: String(lod).repeat(64), texture: 0, compression: 'EXT_meshopt_compression', method: 'none' }));
  const lic = { id: 'Public domain (NASA)', author: 'NASA', sourcePage: 'https://github.com/nasa/NASA-3D-Resources', checked: '2026-12-23', note: NOTE };
  const wide = buildSidecar({ id: 'a-plane', name: 'Plane', kind: 'plane', license: lic, bounds: [[-5.5, 0, -4], [5.5, 2.8, 4]], lods });
  const read3 = (s) => s.lods.map((l) => ({ file: l.file, bytes: l.bytes, sha256: l.sha256, triangles: l.triangles, names: [], extensions: [l.compression], bounds: [[0, 0, 0], [1, 1, 1]], textureSizes: [], wheelNodes: [] }));
  assert.deepEqual(checkModel(wide, read3(wide)), [], 'an aircraft may be wider than it is long');
  const car = { ...wide, kind: 'sedan', class: 'vehicle' };
  assert.match(checkModel(car, read3(car)).join('\n'), /width 11 m is above length 8 m/);
  const airliner = buildSidecar({ id: 'a-jet', name: 'Jet', kind: 'airliner', license: lic, bounds: [[-18, 0, -19], [18, 12, 19]], lods });
  assert.doesNotMatch(checkModel(airliner, read3(airliner)).join('\n'), /outside/, 'a 38 m airliner is not refused as a road vehicle would be');
  const drone = buildSidecar({ id: 'a-drone', name: 'Drone', kind: 'drone', license: lic, bounds: [[-0.25, 0, -0.22], [0.25, 0.12, 0.22]], lods });
  assert.doesNotMatch(checkModel(drone, read3(drone)).join('\n'), /outside/);
  assert.match(checkModel({ ...drone, dimensions: { length: 44, width: 95, height: 12 } }, read3(drone)).join('\n'), /width 95 m is outside/);
  // the sidecar and the manifest carry the licence note, hashes and source file
  assert.equal(wide.licenseNote, NOTE);
  assert.equal(wide.creditRequired, false);
  const m = buildManifest([{ ...wide, sourceFile: { path: 'a.glb', url: 'https://raw.githubusercontent.com/o/r/' + 'f'.repeat(40) + '/a.glb', sha256: 'e'.repeat(64) } }]);
  assert.deepEqual(m.models[0].sha256, ['0'.repeat(64), '1'.repeat(64), '2'.repeat(64)]);
  assert.equal(m.models[0].licenseNote, NOTE);
  assert.equal(m.models[0].sourceFile.sha256, 'e'.repeat(64));
  assert.equal(m.models[0].class, 'aircraft');
  assert.equal(buildManifest([{ ...wide, licenseNote: undefined }]).models[0].licenseNote, undefined);
  // a model's sha256 and a pack's licence note are checked in sources.json
  const bad = structuredClone(sources);
  bad.models[0].sha256 = 'abc';
  bad.packs[bad.models[0].pack].licenseNote = 'short';
  const p = checkSources(bad).join('\n');
  assert.match(p, /sha256 must be 64 lower-case hex digits/);
  assert.match(p, /licenseNote must say in a sentence/);
  assert.equal(sourceFileUrl({ download: 'https://github.com/o/r', commit: 'c'.repeat(40) }, 'A b/C (1).glb'), `https://raw.githubusercontent.com/o/r/${'c'.repeat(40)}/A%20b/C%20(1).glb`);
  assert.deepEqual(creditMarkers(), ['<!-- models:start -->', '<!-- models:end -->']);
  assert.deepEqual(creditMarkers('aircraft/models'), ['<!-- aircraft-models:start -->', '<!-- aircraft-models:end -->']);
});

test('the NASA X-57 is public domain, keeps no insignia and is credited without implying endorsement', () => {
  // @verifies AST-24
  assert.equal(licenseProblem('Public domain (NASA)'), null);
  assert.equal(LICENSES['Public domain (NASA)'].credit, false);
  assert.equal(LICENSES['Public domain (NASA)'].url, 'https://www.nasa.gov/nasa-brand-center/images-and-media/');
  assert.match(creditLine({ name: 'X', author: 'NASA', license: 'Public domain (NASA)', sourcePage: 'https://github.com/nasa/NASA-3D-Resources' }), /X by NASA \(https:\/\/github\.com\/nasa\/NASA-3D-Resources\), Public domain \(NASA\); no credit required/);
  const pack = sources.packs['nasa-3d-resources'];
  assert.equal(pack.download, 'https://github.com/nasa/NASA-3D-Resources');
  assert.equal(pack.commit, NASA_COMMIT);
  assert.equal(pack.license, 'Public domain (NASA)');
  assert.equal(pack.licenseNote, NOTE);
  assert.equal(pack.mirror, undefined, 'taken from NASA\'s own repository');
  const x57 = manifest.models.find((m) => m.id === 'nasa-x57');
  const side = JSON.parse(read('aircraft/models/nasa-x57/nasa-x57.json'));
  for (const s of [x57, side]) {
    assert.equal(s.license, 'Public domain (NASA)');
    assert.equal(s.licenseNote, NOTE);
    assert.equal(`${s.license}; ${s.licenseNote}`, `Public domain (NASA); ${NOTE}`);
    assert.equal(s.author, 'NASA');
    assert.equal(s.sourcePage, 'https://github.com/nasa/NASA-3D-Resources');
    assert.match(s.attribution, /NASA 3D Resources.*public domain \(NASA\).*No NASA insignia or logo is kept, and no NASA endorsement is implied\./);
  }
  assert.equal(side.licenseUrl, 'https://www.nasa.gov/nasa-brand-center/images-and-media/');
  // no texture, so no insignia: the levels hold no images or textures
  for (const f of x57.files) {
    const json = glbJson(readFileSync(join(dir, f)));
    assert.equal((json.images || []).length, 0, f);
    assert.equal((json.textures || []).length, 0, f);
  }
  assert.deepEqual(side.lods.map((l) => l.textureSize), [0, 0, 0]);
  const text = read('aircraft/models/nasa-x57/LICENSE-source.txt');
  assert.match(text, /These assets are free and without copyright\./);
  assert.match(text, new RegExp(`at commit ${NASA_COMMIT}`));
  assert.match(text, /NASA Open Source Agreement Version 1\.3/);
  assert.match(text, /\[usage\]: https:\/\/www\.nasa\.gov\/nasa-brand-center\/images-and-media/);
  assert.match(text, new RegExp(`Note: ${NOTE}`));
});

test('CREDITS.md carries the generated aircraft table and the NASA wording', () => {
  // @verifies AST-13
  const x57 = manifest.models.find((m) => m.id === 'nasa-x57');
  const credits = read('CREDITS.md');
  const table = creditsTable(manifest, sources, 'aircraft/models');
  assert.ok(credits.includes(`<!-- aircraft-models:start -->\n${table}\n<!-- aircraft-models:end -->`), 'CREDITS.md is up to date; run node tools/fbx-to-glb/build-models.mjs --dir aircraft/models --index-only');
  assert.ok(table.includes('| plane | X-57 Maxwell | aircraft/models/nasa-x57 | NASA | https://github.com/nasa/NASA-3D-Resources | Public domain (NASA) |'));
  assert.ok(table.includes(x57.attribution));
  assert.ok(credits.includes(`3D Models/X-57/X-57.glb\` at commit ${NASA_COMMIT}`));
  assert.match(credits, /no insignia, logo or markings; none is kept, and no NASA endorsement is implied/);
  assert.match(credits, /generated by `tools\/build-aircraft\.mjs` and are under this repository's AGPL licence/);
});

test('very large sources: the top transform can be ignored, levels chained and the better fallback pass kept', async () => {
  // @verifies AST-25
  assert.equal(parsePrepArgs(['in.glb', 'out.glb']).opts.rootTransform, true);
  assert.equal(parsePrepArgs(['in.glb', 'out.glb', '--no-root-transform']).opts.rootTransform, false);
  // the fallback pass that reaches the budget with the smaller error wins; none when neither reaches it
  const tries = [{ mode: 'permissive', tris: 1400, err: 0.12 }, { mode: 'sloppy', tris: 1450, err: 0.02 }];
  assert.equal(pickPass(tries, 1500).mode, 'sloppy');
  assert.equal(pickPass([{ ...tries[0], err: 0.01 }, tries[1]], 1500).mode, 'permissive');
  assert.equal(pickPass([tries[0], { ...tries[1], tris: 1600 }], 1500).mode, 'permissive');
  assert.equal(pickPass([{ ...tries[0], tris: 1600 }, { ...tries[1], tris: 1700 }], 1500), null);
  for (const f of ['convert.mjs', 'convert.sh']) {
    const t = read(`tools/fbx-to-glb/${f}`);
    assert.ok(t.includes('--no-root-transform') && t.includes('--chain') && t.includes('--license-note'), f);
  }
  const { Document, NodeIO } = createRequire(join(tools, 'package.json'))('@gltf-transform/core');
  const work = mkdtempSync(join(tmpdir(), 'aircraft-test-'));
  try {
    // a flat "aircraft" 2 m long (nose at -x) and 3 m wide, under a top node tilted 10 degrees
    const doc = new Document();
    const buf = doc.createBuffer();
    const P = [[-1, 0, -1.5], [1, 0, -1.5], [1, 0.2, -1.5], [-1, 0.2, -1.5], [-1, 0, 1.5], [1, 0, 1.5], [1, 0.2, 1.5], [-1, 0.2, 1.5]];
    const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]];
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(Float32Array.from(P.flat())).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint16Array.from(F.flat())).setBuffer(buf));
    const a = (10 * Math.PI) / 180;
    const scene = doc.createScene();
    scene.addChild(doc.createNode('tilted').setMesh(doc.createMesh('tilted').addPrimitive(prim)).setRotation([0, 0, Math.sin(a / 2), Math.cos(a / 2)]));
    const input = join(work, 'tilted.glb');
    await new NodeIO().write(input, doc);
    const height = async (args) => {
      const out = join(work, 'raw.glb');
      const r = spawnSync(process.execPath, [join(tools, 'prep-gltf.mjs'), input, out, '--forward', '-x', ...args], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr + r.stdout);
      const back = await new NodeIO().read(out);
      let lo = Infinity; let hi = -Infinity;
      for (const n of back.getRoot().listNodes()) {
        const pos = n.getMesh()?.listPrimitives()[0]?.getAttribute('POSITION');
        if (!pos) continue;
        const t = n.getTranslation();
        for (let i = 0; i < pos.getCount(); i++) { const y = pos.getElement(i, [])[1] + t[1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      }
      return { h: hi - lo, lo, out: r.stdout };
    };
    const kept = await height([]);
    const level = await height(['--no-root-transform']);
    assert.ok(kept.h > 0.5, `tilted: ${kept.h}`);
    assert.ok(Math.abs(level.h - 0.2) < 1e-4, `level: ${level.h}`);
    assert.ok(Math.abs(level.lo) < 1e-4, 'on the ground');
    assert.match(level.out, /ignored the transform of top node tilted/);
    // the chained levels of a plane wider than it is long pass the check
    const raw = join(work, 'raw.glb');
    const models = join(work, 'models');
    const opt = spawnSync(process.execPath, [join(tools, 'optimize.mjs'), 'test-plane', raw, '--out', models, '--kind', 'plane', '--chain', '--name', 'Test plane',
      '--license', 'Public domain (NASA)', '--author', 'NASA', '--source-page', 'https://github.com/nasa/NASA-3D-Resources', '--checked', '2026-12-23', '--license-note', NOTE], { encoding: 'utf8' });
    assert.equal(opt.status, 0, opt.stderr + opt.stdout);
    const check = spawnSync(process.execPath, [join(tools, 'check.mjs'), join(models, 'test-plane')], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr + check.stdout);
    const side = JSON.parse(readFileSync(join(models, 'test-plane', 'test-plane.json'), 'utf8'));
    assert.equal(side.class, 'aircraft');
    assert.equal(side.licenseNote, NOTE);
    assert.ok(side.dimensions.width > side.dimensions.length);
    // the Blender step does not take --no-root-transform
    const fbx = join(work, 'model.fbx');
    writeFileSync(fbx, 'not read');
    const conv = spawnSync(process.execPath, [join(tools, 'convert.mjs'), 'test-plane', fbx, '--no-root-transform'], { encoding: 'utf8', env: { ...process.env, BLENDER: '/nonexistent', PATH: '' } });
    assert.notEqual(conv.status, 0);
    assert.match(conv.stderr, /--no-root-transform is an option of the Node preparation step/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
