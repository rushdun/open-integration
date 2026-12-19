#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Reads a converted model back and checks it: sidecar fields, file hashes
// and sizes, triangle budgets, mesh compression, wheel names and positions,
// origin on the ground, texture sizes and the name filter. For a real vehicle
// model (a sidecar with a vehicle block) it also checks the metadata, the
// measured size against the stated size, and the source file
// source/<id>.glb: part names, paint material, collision hulls, extensions
// and textures (docs/real-vehicle-models.md).
//
//   node tools/fbx-to-glb/check.mjs <dir>/<id> [--deny regex]

import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join, resolve } from 'node:path';
import { DEFAULTS, checkModel, checkSource, isConvex } from './lib.mjs';

function glbJson(bytes) {
  if (bytes.readUInt32LE(0) !== 0x46546c67) throw new Error('not a glb file');
  const len = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + len).toString('utf8'));
}

async function main() {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  const di = args.indexOf('--deny');
  const deny = di >= 0 ? args[di + 1] : DEFAULTS.deny;
  if (!dir) throw new Error('usage: node tools/fbx-to-glb/check.mjs <dir>/<id> [--deny regex]');
  const id = basename(resolve(dir));
  const sidecarFile = join(dir, `${id}.json`);
  if (!existsSync(sidecarFile)) throw new Error(`${sidecarFile} not found`);
  const sidecar = JSON.parse(readFileSync(sidecarFile, 'utf8'));

  const core = await import('@gltf-transform/core');
  const ext = await import('@gltf-transform/extensions');
  const fn = await import('@gltf-transform/functions');
  const mo = await import('meshoptimizer');
  let sharp = null;
  try { sharp = (await import('sharp')).default; } catch { sharp = null; }
  await mo.MeshoptDecoder.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': mo.MeshoptDecoder });
  if ((sidecar.lods || []).some((l) => /draco/i.test(l.compression || ''))) {
    const draco3d = (await import('draco3dgltf')).default;
    io.registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
  }

  const lods = [];
  for (const s of sidecar.lods || []) {
    const file = join(dir, s.file);
    if (!existsSync(file)) { lods.push({ file: s.file, missing: true }); continue; }
    const bytes = readFileSync(file);
    const json = glbJson(bytes);
    const doc = await io.readBinary(new Uint8Array(bytes));
    const root = doc.getRoot();
    let triangles = 0;
    for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
      const n = p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount();
      triangles += p.getMode() === 4 ? n / 3 : Math.max(0, n - 2);
    }
    const b = fn.getBounds(root.getDefaultScene() || root.listScenes()[0]);
    const names = [
      ...root.listNodes().map((x) => x.getName()), ...root.listMeshes().map((x) => x.getName()),
      ...root.listMaterials().map((x) => x.getName()), ...root.listTextures().map((x) => x.getName()),
      ...root.listTextures().map((x) => x.getURI()),
    ].filter(Boolean);
    const textureSizes = [];
    if (sharp) for (const t of root.listTextures()) {
      const meta = await sharp(Buffer.from(t.getImage())).metadata();
      textureSizes.push([meta.width, meta.height]);
    }
    lods.push({
      file: s.file,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      triangles,
      names,
      extensions: json.extensionsUsed || [],
      bounds: [b.min, b.max],
      textureSizes,
      wheelNodes: root.listNodes().map((x) => x.getName()).filter((n) => /^wheel_/.test(n)),
      nodes: root.listNodes().map((x) => x.getName()),
    });
  }
  const sourceProblems = [];
  if (sidecar.vehicle) {
    const file = join(dir, 'source', `${id}.glb`);
    if (!existsSync(file)) sourceProblems.push(`source/${id}.glb is missing`);
    else {
      const bytes = readFileSync(file);
      const json = glbJson(bytes);
      const doc = await io.readBinary(new Uint8Array(bytes));
      const root = doc.getRoot();
      let triangles = 0;
      const collision = [];
      for (const node of root.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        let tris = 0;
        let vertices = 0;
        const pos = [];
        const idx = [];
        let material = null;
        for (const prim of mesh.listPrimitives()) {
          const a = prim.getAttribute('POSITION');
          const ix = prim.getIndices();
          const n = ix ? ix.getCount() : a.getCount();
          tris += prim.getMode() === 4 ? n / 3 : Math.max(0, n - 2);
          if (/^collision_/.test(node.getName())) {
            const base = vertices;
            for (let i = 0; i < a.getCount(); i++) pos.push(...a.getElement(i, []));
            if (ix) for (const v of ix.getArray()) idx.push(base + v);
            else for (let i = 0; i < a.getCount(); i++) idx.push(base + i);
            vertices += a.getCount();
            if (prim.getMaterial()) material = prim.getMaterial().getName();
          }
        }
        triangles += tris;
        if (/^collision_/.test(node.getName())) {
          collision.push({ name: node.getName(), vertices, triangles: tris, convex: isConvex(pos, idx), material });
        }
      }
      const images = [];
      for (const t of root.listTextures()) {
        let width = 0;
        let height = 0;
        if (sharp) { const meta = await sharp(Buffer.from(t.getImage())).metadata(); width = meta.width; height = meta.height; }
        images.push({ mimeType: t.getMimeType(), width, height });
      }
      sourceProblems.push(...checkSource({
        version: json.asset?.version,
        bytes: bytes.length,
        triangles,
        extensions: json.extensionsUsed || [],
        nodes: root.listNodes().map((x) => x.getName()),
        materials: root.listMaterials().map((x) => x.getName()),
        images,
        animations: (json.animations || []).length,
        skins: (json.skins || []).length,
        cameras: (json.cameras || []).length,
        collision,
      }).map((x) => `source: ${x}`));
      console.log(`[check] source/${id}.glb: ${triangles} triangles, ${(bytes.length / 1048576).toFixed(1)} MB, ${collision.length} collision hulls`);
    }
  }
  const problems = checkModel(sidecar, lods.filter((l) => !l.missing), { deny });
  for (const l of lods) if (l.missing) problems.unshift(`${l.file} is missing`);
  problems.push(...sourceProblems);
  for (const l of lods.filter((x) => !x.missing)) {
    console.log(`[check] ${l.file}: ${l.triangles} triangles, ${(l.bytes / 1024).toFixed(1)} KB, ${l.extensions.join(' ')}, textures ${l.textureSizes.map((t) => t.join('x')).join(' ') || 'none'}`);
  }
  if (problems.length) {
    for (const p of problems) console.error(`[check] FAIL ${p}`);
    process.exit(1);
  }
  console.log(`[check] ${id}: all checks pass`);
}

main().catch((e) => {
  console.error(`check: ${e.message}`);
  process.exit(1);
});
