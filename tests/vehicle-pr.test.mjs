// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SECTIONS, TEMPLATE_MARKER, TITLE_FORMAT, applies, checkBody, checkCommits, checkFolder, checkPullRequest, parseDimensions,
  parseSections, parseTitle, realModelDirs,
} from '../tools/pr/check-vehicle-pr.mjs';
import { META, realSidecar } from './fixtures/real-model.mjs';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const template = read('.github/PULL_REQUEST_TEMPLATE/vehicle-model.md');
const ID = 'testmake-testcar-2024';
const TITLE = `vehicle(${ID}): add hatchback`;
const CHECK_OUTPUT = [
  `[check] source/${ID}.glb: 108 triangles, 0.0 MB, 1 collision hulls`,
  `[check] ${ID}.lod0.glb: 1000 triangles, 19.5 KB, EXT_meshopt_compression, textures 512x512`,
  `[check] ${ID}.lod1.glb: 900 triangles, 19.5 KB, EXT_meshopt_compression, textures 256x256`,
  `[check] ${ID}.lod2.glb: 800 triangles, 19.5 KB, EXT_meshopt_compression, textures 128x128`,
  `[check] ${ID}: all checks pass`,
].join('\n');
const FILES = ['json', 'lod0.glb', 'lod1.glb', 'lod2.glb'].map((e) => `vehicles/models/${ID}/${ID}.${e}`)
  .concat([`source/${ID}.glb`, 'source/vehicle.json', 'LICENSE.txt', 'screenshots/front-three-quarter.png', 'screenshots/side.png', 'screenshots/top.png', 'screenshots/lods.png'].map((f) => `vehicles/models/${ID}/${f}`));
const PROVENANCE = 'Provenance: I, A. Contributor, made this model of the Testmake Testcar (2024) myself from photographs I took and the published dimensions. It contains no part of a model, scan, texture or drawing that I do not have the right to share.';

/** The template filled in as a contributor would. */
function filled(over = {}) {
  const v = { Make: 'Testmake', Model: 'Testcar', Year: '2024', 'Body type': 'hatchback', 'Files added': FILES.join('\n'), ...over };
  let b = template;
  for (const h of ['Make', 'Model', 'Year', 'Body type', 'Files added']) b = b.replace(new RegExp(`(### ${h}\\n<!--[\\s\\S]*?-->\\n)`), `$1${v[h]}\n`);
  b = b.replace(/- \[ \]/g, '- [x]')
    .replace('- [x] Licensed under CC0 or CC BY:', '- [ ] Licensed under CC0 or CC BY:')
    .replace('- [x] Other, with proof:', '- [ ] Other, with proof:');
  const rows = { Length: [4.2, 4.22], Width: [1.8, 1.84], Height: [1.45, 1.45], Wheelbase: [2.6, 2.6], 'Track front': [1.54, 1.54], 'Track rear': [1.54, 1.54] };
  for (const [k, [s, m]] of Object.entries(rows)) b = b.replace(`| ${k} | | |`, `| ${k} | ${s} | ${m} |`);
  b = b.replace('```\n\n```', `\`\`\`\n${CHECK_OUTPUT}\n\`\`\``);
  b = b.replace(/^Provenance: I, <your name>.*$/m, PROVENANCE);
  return b;
}

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'vehicle-pr-'));
  const m = join(dir, 'vehicles', 'models', ID);
  mkdirSync(join(m, 'source'), { recursive: true });
  mkdirSync(join(m, 'screenshots'), { recursive: true });
  writeFileSync(join(dir, 'vehicles', 'models', 'sources.json'), JSON.stringify({ format: 'drive-model-sources', version: 1, packs: {}, models: [{ id: 'pack-car' }] }));
  mkdirSync(join(dir, 'vehicles', 'models', 'pack-car'));
  writeFileSync(join(dir, 'vehicles', 'models', 'pack-car', 'pack-car.json'), '{}');
  writeFileSync(join(m, `${ID}.json`), JSON.stringify(realSidecar(), null, 1));
  for (const l of [0, 1, 2]) writeFileSync(join(m, `${ID}.lod${l}.glb`), 'glb');
  writeFileSync(join(m, 'source', `${ID}.glb`), 'glb');
  writeFileSync(join(m, 'source', 'vehicle.json'), JSON.stringify(META, null, 1));
  writeFileSync(join(m, 'LICENSE.txt'), `Testmake Testcar (2024) model for Drive Assets\nLicence: AGPL-3.0-or-later\n\n${PROVENANCE}\n`);
  for (const s of ['front-three-quarter', 'side', 'top', 'lods']) writeFileSync(join(m, 'screenshots', `${s}.png`), 'png');
  return dir;
}
const COMMITS = `${'a'.repeat(40)}\n${'b'.repeat(40)}\nvehicle(${ID}): add model\n\nSource: own work\nLicence: AGPL-3.0-or-later\n\nSigned-off-by: A. Contributor <a@example.org>\n\0\n`;

test('the title follows vehicle(<make>-<model>-<year>): add <body type>', () => {
  // @verifies AST-17
  assert.equal(TITLE_FORMAT, 'vehicle(<make>-<model>-<year>): add <body type>');
  assert.deepEqual(parseTitle(TITLE), { problems: [], id: ID, year: 2024, bodyType: 'hatchback' });
  assert.equal(parseTitle('vehicle(make-model-estate-2024): add estate').id, 'make-model-estate-2024');
  for (const bad of ['Add a car', 'vehicle(Testmake-Testcar-2024): add hatchback', 'vehicle(testcar-2024): add hatchback', `vehicle(${ID}): adds hatchback`,
    `vehicle(${ID}) add hatchback`, `vehicle(${ID}-x): add hatchback`, '']) {
    assert.ok(parseTitle(bad).problems.length, bad);
  }
  assert.match(parseTitle(`vehicle(${ID}): add limousine`).problems.join(), /body type limousine/);
});

test('a filled vehicle-model template passes and each missing field is named', () => {
  // @verifies AST-17
  const t = parseTitle(TITLE);
  const ok = checkBody(filled(), t);
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.fields.rights, 'own');
  assert.deepEqual(ok.fields.stated, { length: 4.2, width: 1.8, height: 1.45, wheelbase: 2.6, trackFront: 1.54, trackRear: 1.54 });
  const p = (body, title = t) => checkBody(body, title).problems.join('\n');
  // the empty template fails on every field
  const empty = p(template);
  for (const want of [/Make is empty/, /Model is empty/, /Year is empty/, /Body type is empty/, /Files added does not list/, /Scale and axes: "Units are metres/,
    /stated length is empty/, /measured track rear is empty/, /all checks pass/, /Screenshots: "Front three-quarter/, /check exactly one/,
    /fill in <your name>/, /Licence acknowledgement: "I can share/]) assert.match(empty, want);
  assert.match(p(filled().replace(TEMPLATE_MARKER, '')), /does not use the vehicle-model template/);
  assert.match(p(filled().replace('### Screenshots', '### Pictures')), /section "### Screenshots" is missing/);
  assert.match(p(filled({ Year: '2023' })), /title id testmake-testcar-2024 does not match Make, Model and Year \(testmake-testcar-2023\)/);
  assert.match(p(filled({ Year: '24' })), /not a four-digit year/);
  assert.match(p(filled({ 'Body type': 'coupe' })), /title body type hatchback differs from Body type coupe/);
  assert.match(p(filled({ 'Body type': 'limo' })), /Body type limo is not one of/);
  assert.match(p(filled({ Make: '_No response_' })), /Make is empty/);
  assert.match(p(filled().replace('- [x] Top view', '- [ ] Top view')), /Screenshots: "Top view/);
  assert.match(p(filled().replace('- [x] x is right', '- [ ] x is right')), /Scale and axes: "x is right/);
  assert.match(p(filled().replace('| Length | 4.2 | 4.22 |', '| Length | 4.2 | 4.5 |')), /Scale and axes: length measures 4\.5 m/);
  assert.match(p(filled().replace('| Width | 1.8 | 1.84 |', '| Width | 1.8 | |')), /measured width is empty/);
  assert.match(p(filled().replace(`${ID}: all checks pass`, `${ID}: 1 problem`)), /all checks pass/);
  assert.match(p(filled().replace(`[check] ${ID}.lod2.glb`, `[check] ${ID}.glb`)), /LOD2 line is missing/);
  assert.match(p(filled().replace('- [ ] Licensed under CC0 or CC BY:', '- [x] Licensed under CC0 or CC BY:')), /check exactly one/);
  const cc = filled().replace('- [x] Own work', '- [ ] Own work').replace('- [ ] Licensed under CC0 or CC BY:', '- [x] Licensed under CC0 or CC BY:');
  assert.match(p(cc), /https link to the source page/);
  assert.equal(checkBody(cc.replace('- [x] Licensed under CC0 or CC BY:', '- [x] Licensed under CC0 or CC BY: https://example.org/model'), t).fields.rights, 'cc');
  assert.deepEqual(checkBody(cc.replace('- [x] Licensed under CC0 or CC BY:', '- [x] Licensed under CC0 or CC BY: https://example.org/model'), t).problems, []);
  const other = filled().replace('- [x] Own work', '- [ ] Own work').replace('- [ ] Other, with proof:', '- [x] Other, with proof:');
  assert.match(p(other), /proof of rights/);
  assert.match(p(filled().replace(PROVENANCE, '')), /provenance statement is missing/);
  assert.match(p(filled().replace('- [x] I understand that the model is provided', '- [ ] I understand that the model is provided')), /Licence acknowledgement: "I understand that the model/);
  // Windows line endings
  assert.deepEqual(checkBody(filled().replace(/\n/g, '\r\n'), t).problems, []);
  assert.deepEqual(parseDimensions('| Length | 4.2 m | 4.21 |').stated, { length: 4.2 });
  assert.equal(parseSections('### A\n<!-- c -->\nx\n### B\ny').get('A'), 'x');
});

test('the template has every section the check reads, and the default template links to it', () => {
  // @verifies AST-17
  const headings = [...template.matchAll(/^### (.+)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(headings, [...SECTIONS]);
  assert.ok(template.startsWith(TEMPLATE_MARKER));
  assert.ok(template.includes(TITLE_FORMAT));
  for (const row of ['Length', 'Width', 'Height', 'Wheelbase', 'Track front', 'Track rear']) assert.ok(template.includes(`| ${row} | | |`), row);
  const def = read('.github/pull_request_template.md');
  assert.match(def, /template=vehicle-model\.md/);
  assert.ok(def.includes(TITLE_FORMAT));
  assert.ok(!def.includes(TEMPLATE_MARKER));
  const issue = read('.github/ISSUE_TEMPLATE/vehicle-model.yml');
  for (const label of ['Make', 'Model', 'Year', 'Body type', 'Stated dimensions', 'Rights', 'Provenance', 'Acknowledgement']) assert.match(issue, new RegExp(`label: ${label}\\n`), label);
  assert.equal((issue.match(/required: true/g) || []).length, 12);
});

test('every commit carries Signed-off-by and one subject names the model', () => {
  // @verifies AST-17
  assert.deepEqual(checkCommits(COMMITS, ID), []);
  const unsigned = `${'c'.repeat(40)}\n${'a'.repeat(40)}\nvehicle(${ID}): fix wheels\n\0`;
  assert.match(checkCommits(COMMITS + unsigned, ID).join(), /commit cccccccccccc has no Signed-off-by/);
  const merge = `${'d'.repeat(40)}\n${'a'.repeat(40)} ${'e'.repeat(40)}\nMerge branch 'main'\n\0`;
  assert.deepEqual(checkCommits(COMMITS + merge, ID), []);
  assert.match(checkCommits(COMMITS.replace(`vehicle(${ID}): add model`, 'add model'), ID).join(), /no commit subject starts with "vehicle\(testmake-testcar-2024\): "/);
  assert.match(checkCommits(COMMITS.replace('Signed-off-by: A. Contributor <a@example.org>', 'Signed-off-by: A. Contributor'), ID).join(), /no Signed-off-by/);
  assert.deepEqual(checkCommits('', ID), ['no commits found']);
});

test('the model folder follows the layout, with metadata that matches the form', () => {
  // @verifies AST-17
  const dir = repo();
  try {
    const m = join(dir, 'vehicles', 'models', ID);
    assert.deepEqual(realModelDirs([...FILES, 'vehicles/models/index.json', 'vehicles/models/pack-car/pack-car.json', 'README.md'], dir), [ID]);
    const fields = checkBody(filled(), parseTitle(TITLE)).fields;
    assert.deepEqual(checkFolder(dir, ID, fields), []);
    const p = () => checkFolder(dir, ID, fields).join('\n');
    rmSync(join(m, 'screenshots', 'top.png'));
    assert.match(p(), /screenshots\/top\.png \(or \.jpg, \.webp\) is missing/);
    writeFileSync(join(m, 'screenshots', 'top.webp'), Buffer.alloc(1024 * 1024 + 1));
    assert.match(p(), /screenshots\/top\.webp is over 1 MB/);
    writeFileSync(join(m, 'screenshots', 'top.webp'), 'webp');
    assert.deepEqual(checkFolder(dir, ID, fields), []);
    writeFileSync(join(m, 'Notes.TXT'), 'x');
    writeFileSync(join(m, 'source', 'original.fbx'), 'x');
    writeFileSync(join(m, 'source', 'rear-badge.glb'), 'x');
    const out = p();
    assert.match(out, /Notes\.TXT is not part of the folder layout/);
    assert.match(out, /Notes\.TXT: names are lower case/);
    assert.match(out, /source\/original\.fbx is not part of the folder layout/);
    assert.match(out, /source\/rear-badge\.glb matches the name filter/);
    for (const f of ['Notes.TXT', 'source/original.fbx', 'source/rear-badge.glb']) rmSync(join(m, f));
    rmSync(join(m, `${ID}.lod1.glb`));
    assert.match(p(), new RegExp(`${ID}\\.lod1\\.glb is missing`));
    writeFileSync(join(m, `${ID}.lod1.glb`), 'glb');
    writeFileSync(join(m, 'LICENSE.txt'), 'All mine.');
    assert.match(p(), /LICENSE\.txt does not name the licence AGPL-3\.0-or-later/);
    assert.match(p(), /LICENSE\.txt has no "Provenance:" statement/);
    writeFileSync(join(m, 'LICENSE.txt'), `Licence: AGPL-3.0-or-later\n${PROVENANCE}\n`);
    assert.match(checkFolder(dir, ID, { ...fields, make: 'Othermake' }).join(), /Make "Othermake" differs from the sidecar's "Testmake"/);
    assert.match(checkFolder(dir, ID, { ...fields, rights: 'cc' }).join(), /licence AGPL-3\.0-or-later does not fit the rights choice "Licensed under CC0 or CC BY"/);
    writeFileSync(join(m, 'source', 'vehicle.json'), JSON.stringify({ ...META, bodyType: 'coupe', provenance: 'short' }));
    assert.match(p(), /source\/vehicle\.json: provenance statement is shorter than 40/);
    assert.match(p(), /json bodyType differs from source\/vehicle\.json/);
    writeFileSync(join(m, 'source', 'vehicle.json'), JSON.stringify(META));
    const side = realSidecar();
    delete side.vehicle;
    writeFileSync(join(m, `${ID}.json`), JSON.stringify(side));
    assert.match(p(), /has no vehicle block; convert with --vehicle/);
    writeFileSync(join(m, `${ID}.json`), JSON.stringify({ ...realSidecar(), contributor: '' }));
    assert.match(p(), /json: vehicle metadata has no contributor/);
    writeFileSync(join(m, `${ID}.json`), '{');
    assert.match(p(), /is not valid JSON/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the whole pull request: when the check applies, and its result', () => {
  // @verifies AST-17
  const dir = repo();
  try {
    const run = (over = {}) => checkPullRequest({ title: TITLE, body: filled(), files: FILES, commits: COMMITS, root: dir, ...over });
    assert.deepEqual(run(), { applies: true, problems: [], dirs: [ID] });
    assert.equal(run({ title: 'Fix a typo', body: 'Typo.', files: ['README.md'] }).applies, false);
    assert.equal(run({ title: 'Rebuild pack models', body: '', files: ['vehicles/models/pack-car/pack-car.json', 'vehicles/models/index.json'] }).applies, false);
    assert.ok(applies({ title: 'vehicle(x-y-2024): add van', body: '', dirs: [] }));
    assert.ok(applies({ title: 'x', body: `${TEMPLATE_MARKER}\n`, dirs: [] }));
    const untitled = run({ title: 'Add my car' });
    assert.equal(untitled.applies, true);
    assert.match(untitled.problems.join('\n'), /title must be/);
    assert.match(run({ files: ['README.md'] }).problems.join('\n'), /does not add or change vehicles\/models\/testmake-testcar-2024\//);
    mkdirSync(join(dir, 'vehicles', 'models', 'other-car-2020'));
    assert.match(run({ files: [...FILES, 'vehicles/models/other-car-2020/x.glb'] }).problems.join('\n'), /one model per pull request: also changes vehicles\/models\/other-car-2020\//);
    assert.match(run({ commits: COMMITS.replace(/Signed-off-by.*\n/, '') }).problems.join('\n'), /no Signed-off-by/);

    // the command line reads the event payload and writes the folders for the asset check
    const event = join(dir, 'event.json');
    const files = join(dir, 'files.txt');
    const commits = join(dir, 'commits.txt');
    const models = join(dir, 'models.txt');
    writeFileSync(event, JSON.stringify({ pull_request: { title: TITLE, body: filled() } }));
    writeFileSync(files, `${FILES.join('\n')}\n`);
    writeFileSync(commits, COMMITS);
    const cli = (ev = event) => spawnSync(process.execPath, [join(root, 'tools/pr/check-vehicle-pr.mjs'), '--event', ev, '--files', files, '--commits', commits, '--root', dir, '--models-out', models], { encoding: 'utf8' });
    let r = cli();
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /title, template fields, commits, folder and metadata pass/);
    assert.equal(readFileSync(models, 'utf8'), `vehicles/models/${ID}\n`);
    writeFileSync(event, JSON.stringify({ pull_request: { title: 'my car', body: filled() } }));
    r = cli();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /FAIL title must be/);
    assert.equal(readFileSync(models, 'utf8'), `vehicles/models/${ID}\n`);
    writeFileSync(event, JSON.stringify({ pull_request: { title: 'Fix typo', body: 'x' } }));
    writeFileSync(files, 'README.md\n');
    r = cli();
    assert.equal(r.status, 0);
    assert.match(r.stdout, /not a vehicle-model pull request/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the workflow runs on pull_request with read-only access and pinned actions', () => {
  // @verifies AST-17
  const wf = read('.github/workflows/vehicle-model-pr.yml');
  assert.match(wf, /^on:\n {2}pull_request:\n {4}types: \[opened, edited, synchronize, reopened\]$/m);
  assert.doesNotMatch(wf, /pull_request_target/);
  assert.match(wf, /^permissions:\n {2}contents: read$/m);
  assert.doesNotMatch(wf, /secrets\./);
  const uses = [...wf.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 2);
  for (const u of uses) assert.match(u, /^actions\/(checkout|setup-node)@[0-9a-f]{40}$/, u);
  assert.match(wf, /persist-credentials: false/);
  assert.match(wf, /tools\/pr\/check-vehicle-pr\.mjs/);
  assert.match(wf, /tools\/fbx-to-glb\/check\.mjs/);
  assert.match(wf, /npm ci --ignore-scripts/);
  // values from the event go through the environment, not into the script text
  for (const line of wf.split('\n').filter((l) => /\$\{\{/.test(l))) assert.doesNotMatch(line, /^\s+(run:|node|git|if \[)/, line);
});

test('the rules, disclaimers and commit instructions are written down and linked', () => {
  // @verifies AST-18
  const doc = read('docs/real-vehicle-models.md');
  for (const want of [
    /Rushdun loads models of real vehicles only from this repository/,
    /glTF 2\.0 binary, `source\/<id>\.glb`/, /\| Units \| metres \|/, /x right, y up, the front faces -z/, /under the middle of the axles/,
    /`door_fl`, `door_fr`, `door_rl`, `door_rr`/, /`headlight_l`, `headlight_r`, `taillight_l`, `taillight_r`, `brake_l`, `brake_r`, `brake_c`/,
    /`mirror_l`, `mirror_r`/, /`steering_wheel`/, /on the hinge axis/, /a material named `paint`/,
    /\| 8000 \| 3000 \| 1500 \| 512, 256, 128 px \|/, /\| 12000 \| 4000 \| 2000 \| 512, 256, 128 px \|/, /\| 4000 \| 1500 \| 800 \| 256, 128, 64 px \|/,
    /PBR metallic-roughness/, /No embedded video/, /`collision_<part>`/, /at most 255 vertices; together at most 1000 triangles/,
    /\| `provenance` \|/, /\| `contributor` \|/, /\| `mass` \|/,
    /must own the model, or hold rights/, /belong to their owners\. They are used here only to identify the vehicle/,
    /does not mean that the vehicle's maker endorses, sponsors or is affiliated with Rushdun/, /provided without warranty/,
    /https:\/\/rushdun\.github\.io\/terms\.html/, /add no restriction to AGPL-3\.0-or-later/, /not legal advice/,
    /Badges, logos, wordmarks and number plates are removed/, /metadata fields are exempt/,
    /vehicles\/models\/<make>-<model>-<year>\//, /`vehicle\(<id>\): add model`/, /Signed-off-by/, /vehicle\(<make>-<model>-<year>\): add <body type>/,
  ]) assert.match(doc, want);
  assert.ok(doc.includes(TITLE_FORMAT));
  for (const s of SECTIONS) assert.ok(doc.includes(s), s);
  // the doc's budgets are the tools' budgets
  const lib = read('tools/fbx-to-glb/lib.mjs');
  for (const b of ['budgets: [8000, 3000, 1500], textures: [512, 256, 128]', 'budgets: [12000, 4000, 2000], textures: [512, 256, 128]', 'budgets: [4000, 1500, 800], textures: [256, 128, 64]']) assert.ok(lib.includes(b), b);
  const contributing = read('CONTRIBUTING.md');
  assert.match(contributing, /docs\/real-vehicle-models\.md/);
  assert.match(contributing, /vehicle-model\.md/);
  assert.match(contributing, /vehicle-model-pr/);
  assert.match(contributing, /endorses, sponsors or is affiliated with Rushdun/);
  assert.match(contributing, /### Generic models\n\n- Generic shapes only\./);
  assert.match(contributing, /### Real vehicle models\n/);
  const readme = read('README.md');
  assert.match(readme, /## Real vehicle models/);
  assert.match(readme, /docs\/real-vehicle-models\.md/);
  assert.match(readme, /endorses, sponsors or is affiliated with Rushdun/);
});
