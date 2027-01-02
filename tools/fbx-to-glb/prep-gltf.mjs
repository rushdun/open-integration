#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Step 1 of the model pipeline for glTF, GLB and OBJ input, in Node instead
// of Blender: reads the model, cleans it and writes one glb in the Rushdun
// frame (metres, y up, x right, forward is -z, origin on the ground under the
// middle of the axles), for optimize.mjs. An OBJ file is read with its MTL
// files (mtllib, next to it) by obj-lib.mjs. FBX files, and --pose, still go
// through blender_import.py.
//
//   node tools/fbx-to-glb/prep-gltf.mjs in.(gltf|glb|obj) out.glb [options]
//
// Options (as the Blender step's):
//   --scale auto|<factor>     extra scale after import (auto: fixes cm/m mix-ups)
//   --forward +x|-x|+y|-y     axis the front faces, named as after Blender's
//                             glTF import (+y is glTF -z, -y is glTF +z); default +x
//   --deny <regex>            names to remove (case-insensitive)
//   --wheel <regex>           names of wheel nodes or meshes
//   --no-join                 keep body nodes separate
//   --no-root-transform       ignore the rotation, scale and offset of the scene's
//                             top nodes (an export's display tilt); Node step only
//   --fit L,W,H               scale to this length, width and height in metres
//                             (body per axis; wheels stay round)
//   --length L | --height H   scale evenly to this length or height
//   --paint material:<regex>  materials that take the paint colour
//   --paint texture:auto|<#rrggbb>
//                             faces of a texture atlas painted in that colour
//                             (auto: the largest saturated colour) move to a
//                             "paint" material; their shading is kept in
//                             vertex colours
//   --report <file.json>      write what was kept and removed
//
// It drops cameras, lights, animations, morph targets, collision meshes
// (UCX_, UBX_, USP_, UCP_, collision_), level-of-detail copies (*_LOD1, ...)
// and names matching --deny; renames other materials whose names start with
// "paint" to fixed_<name>, so the apps repaint only the paint material; and
// drops KHR_materials_transmission and KHR_materials_volume (glass is drawn
// with its base colour, which saves a render pass per frame on phones).
// Skinned models need the Blender step.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { denyPattern } from './lib.mjs';
import { mtlLibs, objDocument, parseMtl, parseObj } from './obj-lib.mjs';
import { COLLISION, LOD_COPY, PAINT, arrange, paintByTexture, paintNames, parsePrepArgs, transformPrim, triangleCount } from './prep-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const log = (m) => console.log(`[prep-gltf] ${m}`);

async function deps() {
  try {
    const core = await import('@gltf-transform/core');
    const ext = await import('@gltf-transform/extensions');
    const fn = await import('@gltf-transform/functions');
    const mo = await import('meshoptimizer');
    let draco3d = null;
    try { draco3d = (await import('draco3dgltf')).default; } catch { draco3d = null; }
    let sharp = null;
    try { sharp = (await import('sharp')).default; } catch { sharp = null; }
    return { core, ext, fn, mo, draco3d, sharp };
  } catch (e) {
    throw new Error(`the pipeline's packages are missing (${e.message}).\nRun: npm ci --prefix ${relative(process.cwd(), here) || '.'}`);
  }
}

/** A reader for glTF and GLB files that decodes meshopt and, when installed, Draco. */
export async function makeIO(d) {
  await d.mo.MeshoptDecoder.ready;
  const io = new d.core.NodeIO().registerExtensions(d.ext.ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': d.mo.MeshoptDecoder });
  if (d.draco3d) io.registerDependencies({ 'draco3d.decoder': await d.draco3d.createDecoderModule() });
  return io;
}

// Triangle indices of a primitive (strips and fans turned into triangles), or null for points and lines.
function triangles(prim) {
  const n = prim.getIndices() ? prim.getIndices().getCount() : prim.getAttribute('POSITION').getCount();
  const at = prim.getIndices() ? (i) => prim.getIndices().getScalar(i) : (i) => i;
  const mode = prim.getMode();
  if (mode === 4) return Uint32Array.from({ length: n - (n % 3) }, (_, i) => at(i));
  const out = [];
  if (mode === 5) for (let i = 0; i + 2 < n; i++) out.push(...(i % 2 ? [at(i + 1), at(i), at(i + 2)] : [at(i), at(i + 1), at(i + 2)]));
  else if (mode === 6) for (let i = 1; i + 1 < n; i++) out.push(at(0), at(i), at(i + 1));
  else return null;
  return Uint32Array.from(out);
}

// The attributes the pipeline keeps, as plain float arrays.
function attributes(prim) {
  const out = {};
  for (const sem of prim.listSemantics()) {
    const keep = sem === 'POSITION' || sem === 'NORMAL' || sem === 'TANGENT' || sem === 'COLOR_0' || /^TEXCOORD_\d+$/.test(sem);
    if (!keep) continue;
    const acc = prim.getAttribute(sem);
    const size = sem === 'COLOR_0' ? 4 : acc.getElementSize();
    const arr = new Float32Array(acc.getCount() * size);
    const el = [];
    for (let i = 0; i < acc.getCount(); i++) {
      acc.getElement(i, el);
      for (let k = 0; k < size; k++) arr[i * size + k] = k < el.length ? el[k] : 1;
    }
    out[sem] = arr;
  }
  return out;
}

/** Reads an OBJ file and the MTL files it names (next to it) into a document; missing MTL files are reported. */
export function readObjFile(core, file, report = { warnings: [] }) {
  const text = readFileSync(file, 'utf8');
  const mtl = {};
  for (const lib of mtlLibs(text)) {
    const path = join(dirname(file), basename(lib));
    if (existsSync(path)) Object.assign(mtl, parseMtl(readFileSync(path, 'utf8')));
    else report.warnings.push(`${lib} (named by mtllib) is not next to ${basename(file)}; its materials are grey`);
  }
  return objDocument(core, parseObj(text), mtl);
}

/** Reads the scene into parts with node transforms applied; returns { parts, report }. */
export function readParts(doc, opts) {
  const root = doc.getRoot();
  const report = { removed: [], warnings: [] };
  const deny = denyPattern(opts.deny);
  if (root.listSkins().length) throw new Error('the model is skinned; use the Blender step for it (node tools/fbx-to-glb/convert.mjs ... --blender)');
  for (const c of root.listCameras()) { report.removed.push({ name: c.getName() || 'camera', kind: 'camera' }); c.dispose(); }
  for (const a of root.listAnimations()) { report.removed.push({ name: a.getName() || 'animation', kind: 'animation' }); a.dispose(); }
  const scene = root.getDefaultScene() || root.listScenes()[0];
  if (!scene) throw new Error('the file has no scene');
  if (opts.rootTransform === false) {
    for (const top of scene.listChildren()) {
      const m = top.getMatrix();
      if (m.some((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) > 1e-9)) {
        report.warnings.push(`ignored the transform of top node ${top.getName() || 'unnamed'} (--no-root-transform)`);
        top.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      }
    }
  }
  const parts = [];
  scene.traverse((node) => {
    if (node.getExtension('KHR_lights_punctual')) report.removed.push({ name: node.getName() || 'light', kind: 'light' });
    const mesh = node.getMesh();
    if (!mesh) return;
    const name = node.getName() || mesh.getName() || `node_${parts.length}`;
    const meshName = mesh.getName() || '';
    if (COLLISION.test(name)) { report.removed.push({ name, kind: 'collision' }); return; }
    if (LOD_COPY.test(name)) { report.removed.push({ name, kind: 'lod' }); return; }
    if (deny && (deny.test(name) || deny.test(meshName))) { report.removed.push({ name, kind: 'object' }); return; }
    if (node.getExtension('EXT_mesh_gpu_instancing')) report.warnings.push(`${name} uses EXT_mesh_gpu_instancing; only its base transform is kept`);
    const world = node.getWorldMatrix();
    const prims = [];
    for (const p of mesh.listPrimitives()) {
      const mat = p.getMaterial();
      const tris = triangles(p);
      if (!tris) { report.removed.push({ name, kind: 'points or lines' }); continue; }
      if (deny && mat && deny.test(mat.getName())) { report.removed.push({ name: mat.getName(), kind: 'material', object: name, faces: tris.length / 3 }); continue; }
      if (!tris.length) continue;
      prims.push(transformPrim({ material: mat, attributes: attributes(p), indices: tris }, Array.from(world)));
    }
    if (prims.length) parts.push({ name, meshName, prims });
    else report.removed.push({ name, kind: 'empty mesh' });
  });
  return { parts, report, scene };
}

async function textureSampler(sharp) {
  const cache = new Map();
  const pixels = async (tex) => {
    if (!cache.has(tex)) {
      const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      cache.set(tex, { data, w: info.width, h: info.height });
    }
    return cache.get(tex);
  };
  return { pixels, cache };
}

async function main() {
  const { input, output, opts } = parsePrepArgs(process.argv.slice(2));
  const d = await deps();
  const io = await makeIO(d);
  let doc;
  const objWarnings = { warnings: [] };
  if (/\.obj$/i.test(input)) doc = readObjFile(d.core, resolve(input), objWarnings);
  else try { doc = await io.read(resolve(input)); } catch (e) {
    if (/draco/i.test(e.message) && !d.draco3d) throw new Error(`${input} is Draco-compressed and draco3dgltf is not installed: npm ci --prefix ${relative(process.cwd(), here) || '.'}`);
    throw e;
  }
  doc.setLogger(new d.core.Logger(d.core.Logger.Verbosity.WARN));
  const root = doc.getRoot();
  const { parts, report } = readParts(doc, opts);
  report.warnings.push(...objWarnings.warnings);
  report.input = input;
  log(`read ${parts.length} meshes from ${input}`);

  // paint
  const used = [...new Set(parts.flatMap((p) => p.prims.map((x) => x.material)).filter(Boolean))];
  const mode = opts.paint ? opts.paint.split(':')[0] : null;
  const arg = opts.paint ? opts.paint.slice(opts.paint.indexOf(':') + 1) : null;
  const names = paintNames(used.map((m) => m.getName()), mode === 'material' ? arg : null);
  for (const m of used) if (names.has(m.getName())) m.setName(names.get(m.getName()));
  if (mode === 'material') report.paint = { mode: 'material', materials: [...names].filter(([, v]) => /^paint/.test(v)).map(([k]) => k) };
  const renamed = [...names].filter(([, v]) => v.startsWith('fixed_'));
  if (renamed.length) report.warnings.push(`renamed ${renamed.map(([k, v]) => `${k} to ${v}`).join(', ')} so only the paint material takes the paint colour`);
  if (mode === 'texture') {
    if (!d.sharp) throw new Error('--paint texture needs sharp: npm ci --prefix tools/fbx-to-glb');
    const { pixels, cache } = await textureSampler(d.sharp);
    for (const m of used) { const t = m.getBaseColorTexture(); if (t) await pixels(t); }
    const sampler = (prim) => {
      const tex = prim.material && prim.material !== PAINT ? prim.material.getBaseColorTexture() : null;
      const img = tex ? cache.get(tex) : null;
      if (!img) return null;
      return (u, v) => {
        const x = Math.min(img.w - 1, Math.max(0, Math.floor((((u % 1) + 1) % 1) * img.w)));
        const y = Math.min(img.h - 1, Math.max(0, Math.floor((((v % 1) + 1) % 1) * img.h)));
        const o = (y * img.w + x) * 4;
        return [img.data[o] / 255, img.data[o + 1] / 255, img.data[o + 2] / 255];
      };
    };
    const uvSet = (prim) => `TEXCOORD_${prim.material?.getBaseColorTextureInfo?.()?.getTexCoord() ?? 0}`;
    const res = paintByTexture(parts, arg, sampler, uvSet);
    report.paint = { mode: 'texture', ...res };
  }
  let paintMat = null;
  if (parts.some((p) => p.prims.some((x) => x.material === PAINT))) {
    paintMat = doc.createMaterial('paint').setBaseColorFactor([...report.paint.colour, 1]).setRoughnessFactor(0.4).setMetallicFactor(0);
  }
  for (const e of root.listExtensionsUsed().filter((x) => x.extensionName === 'KHR_materials_transmission' || x.extensionName === 'KHR_materials_volume')) {
    for (const m of root.listMaterials()) if (m.getExtension(e.extensionName)) report.removed.push({ name: m.getName(), kind: e.extensionName });
    e.dispose();
  }

  const { nodes } = arrange(parts, opts, report);

  // write the result into the same document, so materials and textures stay
  const scene = root.getDefaultScene() || root.listScenes()[0];
  for (const s of root.listScenes()) if (s !== scene) s.dispose();
  for (const n of root.listNodes()) n.dispose();
  for (const m of root.listMeshes()) m.dispose();
  const buffer = root.listBuffers()[0] || doc.createBuffer();
  const acc = (arr, type) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const TYPE = { 2: 'VEC2', 3: 'VEC3', 4: 'VEC4' };
  for (const n of nodes) {
    const mesh = doc.createMesh(n.name);
    for (const p of n.prims) {
      const prim = doc.createPrimitive().setMaterial(p.material === PAINT ? paintMat : p.material || null);
      for (const [sem, arr] of Object.entries(p.attributes)) {
        const size = sem === 'POSITION' || sem === 'NORMAL' ? 3 : sem === 'TANGENT' || sem === 'COLOR_0' ? 4 : 2;
        prim.setAttribute(sem, acc(arr, TYPE[size]));
      }
      const verts = p.attributes.POSITION.length / 3;
      prim.setIndices(acc(verts > 65535 ? p.indices : Uint16Array.from(p.indices), 'SCALAR'));
      mesh.addPrimitive(prim);
    }
    const node = doc.createNode(n.name).setMesh(mesh).setTranslation(n.translation.map((v) => Math.round(v * 1e6) / 1e6));
    if (n.wheel) node.setExtras({ dw_wheel: true });
    scene.addChild(node);
  }
  for (const e of root.listExtensionsUsed()) {
    if (['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_mesh_quantization', 'KHR_lights_punctual', 'EXT_mesh_gpu_instancing'].includes(e.extensionName)) e.dispose();
  }
  await doc.transform(d.fn.prune());
  root.getAsset().generator = 'Drive Assets model pipeline (prep-gltf)';
  await io.write(resolve(output), doc);

  for (const r of report.removed) log(`removed ${r.kind}: ${r.name}${r.faces ? ` (${r.faces} faces on ${r.object})` : ''}`);
  for (const w of report.warnings) log(`warning: ${w}`);
  const tri = nodes.reduce((s, n) => s + triangleCount(n.prims), 0);
  log(`wrote ${output}: ${tri} triangles, ${nodes.filter((n) => n.wheel).length} wheels`);
  if (opts.report) writeFileSync(opts.report, `${JSON.stringify(report, null, 1)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`prep-gltf: ${e.message}`);
    process.exit(1);
  });
}
