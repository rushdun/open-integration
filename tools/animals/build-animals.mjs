// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Builds the animated animal models in animals/models from their source files (downloaded by hand from the pack's
// own page, as listed in animals/models/sources.json): checks each source's SHA-256, keeps the skin and only the
// animations the apps use, resamples and prunes, compresses with meshopt (EXT_meshopt_compression) and writes one
// GLB per model and the manifest animals/models/index.json.
//
//   node tools/animals/build-animals.mjs <folder with the source files>

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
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
const src = process.argv[2];
if (!src || !existsSync(src)) { console.error('usage: node tools/animals/build-animals.mjs <folder with the source files>'); process.exit(2); }
const sources = JSON.parse(readFileSync(join(root, 'animals', 'models', 'sources.json'), 'utf8'));
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const out = { format: 'drive-animal-models', version: 1, models: [] };
for (const m of sources.models) {
  const pack = sources.packs[m.pack], file = join(src, m.file), bytes = readFileSync(file);
  if (sha(bytes) !== m.sha256) throw new Error(`${m.id}: ${m.file} is not the file listed (sha256 ${sha(bytes)})`);
  const doc = await io.read(file), keep = new Set(m.animations);
  for (const a of doc.getRoot().listAnimations()) if (!keep.has(a.getName())) a.dispose();
  // channels that move nothing drawn: helper bones for inverse kinematics (IK targets and pole targets carry no
  // skin weights) and scale tracks that stay at 1
  const helper = /^(IK|PoleTarget|FF)/;
  let dropped = 0;
  for (const a of doc.getRoot().listAnimations()) for (const ch of a.listChannels()) {
    const node = ch.getTargetNode(), out = ch.getSampler() && ch.getSampler().getOutput(), arr = out ? out.getArray() : null;
    const unitScale = ch.getTargetPath() === 'scale' && arr && arr.every((v) => Math.abs(v - 1) < 1e-4);
    if ((node && helper.test(node.getName())) || unitScale) { ch.dispose(); dropped++; }
  }
  if (dropped) console.log(`${m.id}: ${dropped} animation channels move nothing drawn and were dropped`);
  const have = doc.getRoot().listAnimations().map((a) => a.getName());
  for (const a of m.animations) if (!have.includes(a)) throw new Error(`${m.id}: no animation ${a}`);
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) tris += (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;
  // meshopt with its filters on the float data, not quantized: the app paints marks from the rest-pose positions
  // in the model's own units, which quantizing would rescale
  await doc.transform(dedup(), resample(), prune(), reorder({ encoder: MeshoptEncoder }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const glb = await io.writeBinary(doc), rel = `${m.id}/${m.id}.glb`;
  writeFileSync(join(root, 'animals', 'models', rel), glb);
  out.models.push({ id: m.id, name: m.name, kind: m.kind, class: 'animal', file: rel, triangles: tris, bytes: glb.length, sha256: sha(glb), animations: m.animations,
    sourceUnits: m.sourceUnits, forward: m.forward, materials: m.materials, license: pack.license, author: pack.author, sourcePage: pack.sourcePage, attribution: pack.attribution });
  console.log(`${m.id}: ${tris} triangles, ${glb.length} bytes, animations ${m.animations.join(', ')}`);
}
writeFileSync(join(root, 'animals', 'models', 'index.json'), JSON.stringify(out, null, 1) + '\n');
