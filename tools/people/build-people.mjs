// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Builds the animated pedestrian models in people/models from their source files (the glTF files of the packs'
// Google Drive folders, linked from each pack's own page, as listed in people/models/sources.json): checks each
// source's SHA-256, keeps the skin and only the walking clips (Idle, Walk, Run), drops the channels of helper bones
// that move nothing drawn, scales the figure to a real adult stature (baked into the vertices, joints, inverse bind
// matrices and animation translations, so the file is in metres with no scaled node), puts the feet on the ground,
// measures the ground speed that matches each moving clip, stores the skin weights as bytes, resamples and prunes,
// compresses with meshopt (EXT_meshopt_compression) and writes one GLB per figure, its licence text, the manifest
// people/models/index.json and the people table in CREDITS.md.
//
//   node tools/people/build-people.mjs <folder with the source files> [--fetch]
//
// The folder holds each pack's files under the pack's name, as listed (<pack>/<file>). With --fetch, files that
// are missing are downloaded into it with curl from their Google Drive ids and checked before use.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..');
const req = createRequire(join(root, 'tools', 'fbx-to-glb', 'package.json'));
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTMeshoptCompression } = req('@gltf-transform/extensions');
const { prune, resample, dedup, reorder } = req('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder } = req('meshoptimizer');

const sha = (b) => createHash('sha256').update(b).digest('hex');
const round = (v, n = 3) => Math.round(v * 10 ** n) / 10 ** n;
const args = process.argv.slice(2), src = args.find((a) => !a.startsWith('--')), fetch = args.includes('--fetch');
if (!src || (!existsSync(src) && !fetch)) { console.error('usage: node tools/people/build-people.mjs <folder with the source files> [--fetch]'); process.exit(2); }
const sources = JSON.parse(readFileSync(join(root, 'people', 'models', 'sources.json'), 'utf8'));

/** The source file of a model or licence, downloaded first with --fetch when missing; checked against its sha256. */
function sourceFile(packName, file) {
  const pack = sources.packs[packName], entry = pack.files[file], path = join(src, packName, ...file.split('/'));
  if (!entry) throw new Error(`${packName}: ${file} is not listed in its files`);
  if (!existsSync(path)) {
    if (!fetch) throw new Error(`${path} is missing (download it from ${pack.download}, or run with --fetch)`);
    mkdirSync(dirname(path), { recursive: true });
    const r = spawnSync('curl', ['-fsSL', '--proto', '=https', '-o', path, `https://drive.usercontent.google.com/download?id=${entry.id}&export=download&confirm=t`], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`curl could not download ${file}`);
  }
  const bytes = readFileSync(path);
  if (sha(bytes) !== entry.sha256) throw new Error(`${packName}: ${file} is not the file listed (sha256 ${sha(bytes)})`);
  return { path, bytes };
}

// ---- small matrix and quaternion helpers (column-major 4x4, as glTF) ----
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const compose = (t, q, s) => {
  const [x, y, z, w] = q, xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [(1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0, 2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
    2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1];
};
const slerp = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], bb = b;
  if (d < 0) { d = -d; bb = b.map((v) => -v); }
  if (d > 0.9995) { const o = a.map((v, i) => v + (bb[i] - v) * t), l = Math.hypot(...o); return o.map((v) => v / l); }
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((v, i) => wa * v + wb * bb[i]);
};

/** Samples one animation channel at time t (LINEAR or STEP). */
function sample(ch, t) {
  const s = ch.getSampler(), inp = s.getInput().getArray(), out = s.getOutput().getArray(), n = out.length / inp.length;
  const at = (i) => Array.from(out.slice(i * n, i * n + n));
  if (t <= inp[0]) return at(0);
  if (t >= inp[inp.length - 1]) return at(inp.length - 1);
  let i = 0;
  while (inp[i + 1] < t) i++;
  if (s.getInterpolation() === 'STEP') return at(i);
  const f = (t - inp[i]) / (inp[i + 1] - inp[i]), a = at(i), b = at(i + 1);
  return ch.getTargetPath() === 'rotation' ? slerp(a, b, f) : a.map((v, k) => v + (b[k] - v) * f);
}

/** World position of a node at time t of an animation (the node's path from the scene root, each node posed by its channels). */
function worldAt(node, anim, t) {
  const chain = [];
  for (let n = node; n; n = n.getParentNode()) chain.unshift(n);
  let m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const n of chain) {
    const trs = { translation: n.getTranslation(), rotation: n.getRotation(), scale: n.getScale() };
    for (const ch of anim.listChannels()) if (ch.getTargetNode() === n && trs[ch.getTargetPath()]) trs[ch.getTargetPath()] = sample(ch, t);
    m = mul(m, compose(trs.translation, trs.rotation, trs.scale));
  }
  return [m[12], m[13], m[14]];
}

/**
 * The ground speed (m/s) that keeps a moving clip's feet from sliding: while a foot is on the ground (within 3 cm of
 * its lowest point in the clip) it moves backwards at the speed the figure should move forwards. The median over
 * both feet and the clip.
 */
function groundSpeed(anim, feet, forward, duration) {
  const N = 240, dt = duration / N, speeds = [];
  for (const foot of feet) {
    const pts = Array.from({ length: N + 1 }, (_, i) => worldAt(foot, anim, i * dt));
    const low = Math.min(...pts.map((p) => p[1]));
    for (let i = 0; i < N; i++) {
      if (pts[i][1] > low + 0.03 || pts[i + 1][1] > low + 0.03) continue;
      speeds.push(-(pts[i + 1][forward.axis] - pts[i][forward.axis]) * forward.sign / dt);
    }
  }
  if (!speeds.length) return null;
  speeds.sort((a, b) => a - b);
  return speeds[Math.floor(speeds.length / 2)];
}

const bbox = (doc) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const a = p.getAttribute('POSITION'), e = [];
    for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], e[k]); hi[k] = Math.max(hi[k], e[k]); } }
  }
  return { lo, hi };
};
/** Highest rest-pose point of the primitives whose material matches rx. */
const topOf = (doc, rx) => {
  let top = -Infinity;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    if (!rx.test(p.getMaterial()?.getName() || '')) continue;
    const a = p.getAttribute('POSITION'), e = [];
    for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); top = Math.max(top, e[1]); }
  }
  return top;
};

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
for (const [name, pack] of Object.entries(sources.packs)) for (const lf of pack.licenseFiles) sourceFile(name, lf.file);
const out = { format: 'drive-people-models', version: 1, models: [] };
for (const m of sources.models) {
  const pack = sources.packs[m.pack], { path } = sourceFile(m.pack, m.file);
  const doc = await io.read(path), r = doc.getRoot(), keep = new Set(m.animations);
  if (r.listSkins().length !== 1) throw new Error(`${m.id}: expected one skin, found ${r.listSkins().length}`);
  // parts a pedestrian does not carry (a prop in the figure's hand), named in sources.json
  for (const name of m.remove || []) {
    const nodes = r.listNodes().filter((n) => n.getName() === name);
    if (!nodes.length) throw new Error(`${m.id}: no node ${name} to remove`);
    for (const n of nodes) { n.getMesh()?.dispose(); n.dispose(); }
  }
  // an animation's samplers and their keys are disposed with it, or the writer keeps their accessors
  const drop = (a) => { for (const ch of a.listChannels()) ch.dispose(); for (const sm of a.listSamplers()) sm.dispose(); a.dispose(); };
  for (const a of r.listAnimations()) if (!keep.has(a.getName())) drop(a);
  const have = r.listAnimations().map((a) => a.getName());
  for (const a of m.animations) if (!have.includes(a)) throw new Error(`${m.id}: no animation ${a}`);

  // channels that move nothing drawn: bones with no skin weight on them or below them (IK and pole targets), and
  // scale tracks that stay at 1
  const weighted = new Set(), joints = r.listSkins()[0].listJoints();
  for (const mesh of r.listMeshes()) for (const p of mesh.listPrimitives()) {
    for (let set = 0; p.getAttribute(`JOINTS_${set}`); set++) {
      const J = p.getAttribute(`JOINTS_${set}`), W = p.getAttribute(`WEIGHTS_${set}`), j = [], w = [];
      for (let i = 0; i < J.getCount(); i++) { J.getElement(i, j); W.getElement(i, w); for (let k = 0; k < 4; k++) if (w[k] > 0) weighted.add(joints[j[k]]); }
    }
  }
  const drawn = (n) => weighted.has(n) || n.listChildren().some(drawn);
  let dropped = 0;
  for (const a of r.listAnimations()) for (const ch of a.listChannels()) {
    const node = ch.getTargetNode(), arr = ch.getSampler()?.getOutput()?.getArray();
    const unitScale = ch.getTargetPath() === 'scale' && arr && arr.every((v) => Math.abs(v - 1) < 1e-4);
    if ((node && joints.includes(node) && !drawn(node)) || unitScale) { const sm = ch.getSampler(); ch.dispose(); if (sm && !sm.listParents().some((p) => p.propertyType === 'AnimationChannel')) sm.dispose(); dropped++; }
  }

  // the figure faces the side its eyes are on; measured in the source before scaling
  const eyes = [];
  for (const mesh of r.listMeshes()) for (const p of mesh.listPrimitives()) if (/^eye/i.test(p.getMaterial()?.getName() || '')) {
    const a = p.getAttribute('POSITION'), e = [];
    for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); eyes.push(e[2]); }
  }
  const forward = { axis: 2, sign: eyes.reduce((s, z) => s + z, 0) >= 0 ? 1 : -1 };
  const source = bbox(doc), headTop = topOf(doc, /^skin$/i);
  if (!(headTop > 0)) throw new Error(`${m.id}: no Skin material to measure the stature from`);

  // scale to the stature: every translation (nodes, inverse bind matrices, animation translations) and every
  // position by k, which is exact for a uniform scale; then lift the feet onto the ground
  const k = m.stature / headTop;
  for (const n of r.listNodes()) n.setTranslation(n.getTranslation().map((v) => v * k));
  for (const s of r.listSkins()) {
    const ibm = s.getInverseBindMatrices(), arr = ibm.getArray().slice();
    for (let i = 0; i < arr.length; i += 16) for (let c = 12; c < 15; c++) arr[i + c] *= k;
    ibm.setArray(arr);
  }
  const scaledOutputs = new Set();
  for (const a of r.listAnimations()) for (const ch of a.listChannels()) {
    if (ch.getTargetPath() !== 'translation') continue;
    const o = ch.getSampler().getOutput();
    if (scaledOutputs.has(o)) continue;
    scaledOutputs.add(o);
    o.setArray(o.getArray().map((v) => v * k));
  }
  const scaledPositions = new Set();
  for (const mesh of r.listMeshes()) for (const p of mesh.listPrimitives()) {
    const a = p.getAttribute('POSITION');
    if (scaledPositions.has(a)) continue;
    scaledPositions.add(a);
    a.setArray(a.getArray().map((v) => v * k));
  }
  // the lift goes on the root bones, not on a node above the mesh: a skinned mesh's own node and its parents stay
  // at the identity, as renderers that bind the mesh to its node's world matrix (three.js) expect
  const lift = -bbox(doc).lo[1];
  const roots = joints.filter((j) => !joints.includes(j.getParentNode()));
  for (const n of roots) { const t = n.getTranslation(); n.setTranslation([t[0], t[1] + lift, t[2]]); }
  for (const a of r.listAnimations()) for (const ch of a.listChannels()) {
    if (ch.getTargetPath() !== 'translation' || !roots.includes(ch.getTargetNode())) continue;
    const o = ch.getSampler().getOutput(), arr = o.getArray().slice();
    for (let i = 1; i < arr.length; i += 3) arr[i] += lift;
    o.setArray(arr);
  }
  for (const a of scaledPositions) {
    const arr = a.getArray().slice();
    for (let i = 1; i < arr.length; i += 3) arr[i] += lift;
    a.setArray(arr);
  }
  for (const s of r.listSkins()) {
    // the rest pose moves up with the vertices: each inverse bind matrix is multiplied on the right by a lift down
    const ibm = s.getInverseBindMatrices(), arr = ibm.getArray().slice();
    for (let i = 0; i < arr.length; i += 16) for (let c = 0; c < 3; c++) arr[i + 12 + c] -= arr[i + 4 + c] * lift;
    ibm.setArray(arr);
  }

  const feet = joints.filter((j) => /^foot/i.test(j.getName()) && weighted.has(j));
  const animations = r.listAnimations().map((a) => {
    const duration = Math.max(...a.listSamplers().map((s) => s.getInput().getMax([])[0]));
    const speed = /^(walk|run)/i.test(a.getName()) && feet.length ? groundSpeed(a, feet, forward, duration) : null;
    return { name: a.getName(), duration: round(duration), ...(speed !== null ? { speed: round(speed, 2) } : {}) };
  }).sort((a, b) => m.animations.indexOf(a.name) - m.animations.indexOf(b.name));

  let tris = 0;
  for (const mesh of r.listMeshes()) for (const p of mesh.listPrimitives()) tris += (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;
  const size = bbox(doc);
  // skin weights as normalized bytes (core glTF, no extension), summing to exactly 255 per vertex; positions and
  // normals stay float, then meshopt with its filters, as the animals
  for (const mesh of r.listMeshes()) for (const p of mesh.listPrimitives()) for (let set = 0; p.getAttribute(`WEIGHTS_${set}`); set++) {
    const W = p.getAttribute(`WEIGHTS_${set}`);
    if (W.getComponentType() === 5121) continue;
    const n = W.getCount(), q = new Uint8Array(n * 4), w = [];
    for (let i = 0; i < n; i++) {
      W.getElement(i, w);
      const sum = w.reduce((a, b) => a + b, 0) || 1, b = w.map((v) => Math.round((v / sum) * 255));
      const big = b.indexOf(Math.max(...b));
      b[big] += 255 - b.reduce((a, c) => a + c, 0);
      q.set(b, i * 4);
    }
    W.setArray(q).setNormalized(true);
  }
  await doc.transform(dedup(), resample(), prune(), reorder({ encoder: MeshoptEncoder }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  r.getAsset().generator = 'Drive Assets people builder (tools/people/build-people.mjs)';
  const glb = await io.writeBinary(doc), rel = `${m.id}/${m.id}.glb`;
  mkdirSync(join(root, 'people', 'models', m.id), { recursive: true });
  writeFileSync(join(root, 'people', 'models', rel), glb);
  const licence = pack.licenseFiles.map((lf) => `----- ${lf.file} -----\n${sourceFile(m.pack, lf.file).bytes.toString('utf8').trimEnd()}\n`).join('\n');
  writeFileSync(join(root, 'people', 'models', m.id, 'LICENSE-source.txt'), `${pack.title} by ${pack.author}\nSource: ${pack.sourcePage}\nDownloaded from: ${pack.download} (the Google Drive folder linked from the source page); file ${m.file}, sha256 ${m.sha256 || pack.files[m.file].sha256}\nLicence: ${pack.license}\n${pack.licenseNote ? `Note: ${pack.licenseNote}\n` : ''}Licence checked on ${pack.checked}. The source page states: "${pack.licenseStatement}"\n\n${licence}`);
  const materials = [...new Set(r.listMaterials().map((x) => x.getName()))];
  out.models.push({
    id: m.id, name: m.name, kind: 'pedestrian', class: 'pedestrian', figure: m.figure, file: rel, triangles: tris, bytes: glb.length, sha256: sha(glb),
    height: round(size.hi[1]), stature: m.stature, scale: round(k, 5),
    size: { width: round(size.hi[0] - size.lo[0]), depth: round(size.hi[2] - size.lo[2]), pose: 'rest (arms out)' },
    forward: forward.sign > 0 ? '+z' : '-z', animations, ...(m.remove ? { removed: m.remove } : {}),
    materials: { skin: materials.find((x) => /^skin$/i.test(x)), hair: materials.filter((x) => /^hair/i.test(x)), all: materials },
    sourceUnits: { height: round(source.hi[1]), stature: round(headTop) },
    license: pack.license, author: pack.author, sourcePage: pack.sourcePage, attribution: pack.attribution,
  });
  console.log(`${m.id}: ${tris} triangles, ${glb.length} bytes, height ${round(size.hi[1])} m (scale ${round(k, 4)}), ${dropped} channels dropped, ${animations.map((a) => `${a.name} ${a.duration} s${a.speed ? ` ${a.speed} m/s` : ''}`).join(', ')}`);
}
writeFileSync(join(root, 'people', 'models', 'index.json'), JSON.stringify(out, null, 1) + '\n');
// the credits table in CREDITS.md, between its people-models markers
const cell = (v) => String(v).replace(/\|/g, '\\|');
const table = ['| Kind | Model | Folder | Author | Source page | Licence | Credit |', '|---|---|---|---|---|---|---|',
  ...out.models.map((m) => `| ${m.kind} | ${cell(m.name)} | people/models/${m.id} | ${cell(m.author)} | ${m.sourcePage} | ${m.license} | ${cell(m.attribution)} |`)].join('\n');
const creditsFile = join(root, 'CREDITS.md'), credits = readFileSync(creditsFile, 'utf8');
const [start, end] = ['<!-- people-models:start -->', '<!-- people-models:end -->'], i = credits.indexOf(start), j = credits.indexOf(end);
if (i < 0 || j < i) throw new Error(`CREDITS.md has no ${start} ... ${end} markers`);
writeFileSync(creditsFile, `${credits.slice(0, i + start.length)}\n${table}\n${credits.slice(j)}`);
