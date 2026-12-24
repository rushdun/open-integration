// SPDX-License-Identifier: AGPL-3.0-or-later
// Turns a landmark model (GLB) into three levels of detail for the world map: nodes flattened, the model
// stood on the ground with its middle at the origin (y up, metres), simplified with meshoptimizer to the
// triangle budgets (each level from the one before), textures resized, and meshopt-compressed.
// Uses the packages of tools/fbx-to-glb (npm ci --prefix tools/fbx-to-glb).
//   import { buildLandmark } from './landmark.mjs'

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(here, '..', 'fbx-to-glb', 'package.json'));
const load = async (name) => import(req.resolve(name));

export const LANDMARK_BUDGETS = Object.freeze([60000, 15000, 3000]);
export const LANDMARK_TEXTURES = Object.freeze([1024, 512, 256]);
export const LANDMARK_MAX_BYTES = 3 * 1024 * 1024;

/** Triangle targets for the levels of a model of `source` triangles: never more than the source. */
export function lodTargets(source, budgets = LANDMARK_BUDGETS) {
  return budgets.map((b) => Math.min(b, source));
}

/** Attributes whose vertex size is not a multiple of 4 bytes (meshopt cannot encode them) turned into floats. */
export function widenAttributes(doc) {
  let n = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) for (const a of p.listAttributes()) {
    if ((a.getElementSize() * a.getComponentSize()) % 4 === 0) continue;
    const src = a.getArray(), out = new Float32Array(src.length), norm = a.getNormalized();
    const max = src instanceof Int8Array ? 127 : src instanceof Uint8Array ? 255 : src instanceof Int16Array ? 32767 : src instanceof Uint16Array ? 65535 : 1;
    for (let i = 0; i < src.length; i++) out[i] = norm ? Math.max(-1, src[i] / max) : src[i];
    a.setArray(out).setNormalized(false); n++;
  }
  return n;
}

function triangles(doc) {
  let n = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    if (p.getMode() !== 4) continue;
    const idx = p.getIndices(), pos = p.getAttribute('POSITION');
    n += Math.floor((idx ? idx.getCount() : pos ? pos.getCount() : 0) / 3);
  }
  return n;
}

/**
 * Builds the levels from GLB bytes. Returns {levels: [{lod, bytes, triangles}], source: triangles,
 * size: [x, y, z] metres of the source as stood}.
 */
export async function buildLandmark(glb, { budgets = LANDMARK_BUDGETS, textures = LANDMARK_TEXTURES } = {}) {
  const core = await load('@gltf-transform/core'), ext = await load('@gltf-transform/extensions'), fn = await load('@gltf-transform/functions');
  const mo = await load('meshoptimizer'); let sharp = null; try { sharp = (await load('sharp')).default; } catch { sharp = null; }
  await mo.MeshoptEncoder.ready; await mo.MeshoptDecoder.ready; await mo.MeshoptSimplifier.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': mo.MeshoptDecoder, 'meshopt.encoder': mo.MeshoptEncoder });
  const doc = await io.readBinary(new Uint8Array(glb));
  doc.setLogger(new core.Logger(core.Logger.Verbosity.WARN));
  for (const a of doc.getRoot().listAnimations()) a.dispose();
  for (const sk of doc.getRoot().listSkins()) sk.dispose();
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) for (const t of p.listTargets()) { p.removeTarget(t); t.dispose(); }
  await doc.transform(fn.flatten(), fn.dedup(), fn.prune(), fn.weld(), fn.join());
  // stand it on the ground, centred, through one new top node
  const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
  const b = fn.getBounds(scene), cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const top = doc.createNode('landmark').setTranslation([-cx, -b.min[1], -cz]);
  for (const n of scene.listChildren()) { scene.removeChild(n); top.addChild(n); }
  scene.addChild(top);
  await doc.transform(fn.flatten());
  const source = triangles(doc), targets = lodTargets(source, budgets);
  let from = await io.writeBinary(doc), fromTris = source;
  const levels = [];
  for (let lod = 0; lod < targets.length; lod++) {
    let d = null, tris = Infinity, ratio = Math.min(1, targets[lod] / Math.max(1, fromTris)), error = 0.002;
    for (let a = 0; a < 8 && tris > targets[lod]; a++) {
      d = await io.readBinary(from); d.setLogger(new core.Logger(core.Logger.Verbosity.WARN));
      if (ratio < 1) await d.transform(fn.simplify({ simplifier: mo.MeshoptSimplifier, ratio, error, lockBorder: false }), fn.prune());
      tris = triangles(d); error = Math.min(1, error * 3);
    }
    if (tris > targets[lod]) { // the regular pass keeps the shape too strictly: finish with the sloppy one, per primitive
      for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
        const idx = p.getIndices(), pos = p.getAttribute('POSITION'); if (!idx || !pos) continue;
        const want = Math.max(3, Math.floor((idx.getCount() * targets[lod]) / tris / 3) * 3);
        const out = mo.MeshoptSimplifier.simplifySloppy(new Uint32Array(idx.getArray()), new Float32Array(pos.getArray()), 3, null, want, 1)[0];
        idx.setArray(new Uint32Array(out));
      }
      await d.transform(fn.prune()); tris = triangles(d);
    }
    from = await io.writeBinary(d); fromTris = tris;
    if (sharp && d.getRoot().listTextures().length) await d.transform(fn.textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [textures[lod], textures[lod]] }));
    widenAttributes(d);
    d.getRoot().getAsset().generator = 'Rushdun open-integration landmark pipeline';
    const plain = await io.writeBinary(d);
    let bytes;
    try {
      await d.transform(fn.meshopt({ encoder: mo.MeshoptEncoder, level: 'medium' }));
      bytes = Buffer.from(await io.writeBinary(d));
    } catch (e) { // keep the level quantized but without meshopt, and say which accessor layouts it has
      const layouts = new Set();
      for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) for (const sem of p.listSemantics()) { const a = p.getAttribute(sem); layouts.add(`${sem} ${a.getType()} ${a.getComponentSize()}B`); }
      console.log(`landmark LOD${lod}: meshopt compression failed (${e.message}); attribute layouts: ${[...layouts].join(', ')}; writing it quantized instead`);
      const q = await io.readBinary(plain); q.setLogger(new core.Logger(core.Logger.Verbosity.WARN));
      await q.transform(fn.quantize());
      bytes = Buffer.from(await io.writeBinary(q));
    }
    levels.push({ lod, bytes, triangles: tris });
  }
  return { levels, source, size: [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]] };
}
