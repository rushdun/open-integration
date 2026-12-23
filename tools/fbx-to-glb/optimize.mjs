#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Step 2 of the model pipeline: turns the glb written by blender_import.py
// into levels of detail with reduced textures and mesh compression, plus a
// <id>.json sidecar.
//
//   node tools/fbx-to-glb/optimize.mjs <id> <in.glb> [options]
//
// Options:
//   --out <dir>            output folder (default vehicles/models)
//   --kind <kind>          road-user kind (sedan, suv, pickup, van, truck, bus, police,
//                          taxi, ambulance, firetruck, motorcycle, cyclist, pedestrian,
//                          child) or aircraft kind (drone, plane, heli, airliner);
//                          sets the class and the default budgets
//   --budgets a,b,c        triangle budgets for LOD0..LOD2 (default from the kind,
//                          else 20000,6000,1500)
//   --textures a,b,c       largest texture side for LOD0..LOD2 (default from the
//                          kind, else 1024,512,256)
//   --lod-step <f>         each level has at most this share of the one before (0.5)
//   --no-webp              keep PNG/JPEG textures (resized) instead of WebP
//   --no-textures          drop all textures, keeping material colours
//   --chain                simplify each level from the level before it instead of
//                          from the source, which keeps the shape of a very large
//                          source (a million triangles) at the lowest levels
//   --draco                Draco compression instead of meshopt (needs draco3dgltf)
//   --name <text>          display name (default from the presets)
//   --blueprint <id>       CARLA blueprint id (default from the presets)
//   --source <text>        source line, replaces "CARLA <blueprint>, exported by the author"
//   --license <id>         CC0-1.0, CC-BY-4.0, CC-BY-3.0 or "Public domain (NASA)"
//                          (third-party models)
//   --license-note <text>  what else the source asks of users (kept in the sidecar)
//   --license-url <url>    licence text (default: the Creative Commons page)
//   --author <text>        author as the source page names them
//   --source-page <url>    the author's own page the model was taken from
//   --attribution <text>   credit wording the licence or author asks for
//   --checked <date>       date the licence was checked, YYYY-MM-DD
//   --vehicle <file.json>  real vehicle metadata (make, model, year, body type,
//                          stated dimensions, licence, provenance; see
//                          docs/real-vehicle-models.md), written into the sidecar
//   --deny <regex>         names to remove (default badge|logo|emblem|decal|brand|plate)

import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULTS, PRESETS, KINDS, validateId, parseList, planLods, nextRatio, denyPattern, nameWheels,
  buildSidecar, lodFile, formatTable, pickPass,
} from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));

async function deps() {
  try {
    const core = await import('@gltf-transform/core');
    const ext = await import('@gltf-transform/extensions');
    const fn = await import('@gltf-transform/functions');
    const mo = await import('meshoptimizer');
    let sharp = null;
    try { sharp = (await import('sharp')).default; } catch { sharp = null; }
    return { core, ext, fn, mo, sharp };
  } catch (e) {
    throw new Error(`the optimiser's packages are missing (${e.message}).\nRun: npm ci --prefix ${relative(process.cwd(), here) || '.'}`);
  }
}

function parseArgs(argv) {
  const o = { webp: true, draco: false, out: DEFAULTS.outDir, deny: DEFAULTS.deny, lodStep: DEFAULTS.lodStep };
  const lic = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--no-webp') o.webp = false;
    else if (a === '--no-textures') o.textures0 = true;
    else if (a === '--chain') o.chain = true;
    else if (a === '--draco') o.draco = true;
    else if (a === '--out') o.out = val();
    else if (a === '--budgets') o.budgets = parseList(val(), 3, '--budgets');
    else if (a === '--textures') o.textures = parseList(val(), 3, '--textures');
    else if (a === '--name') o.name = val();
    else if (a === '--blueprint') o.blueprint = val();
    else if (a === '--source') o.source = val();
    else if (a === '--deny') o.deny = val();
    else if (a === '--kind') o.kind = val();
    else if (a === '--lod-step') o.lodStep = Number(val());
    else if (a === '--license') lic.id = val();
    else if (a === '--license-url') lic.url = val();
    else if (a === '--author') lic.author = val();
    else if (a === '--source-page') lic.sourcePage = val();
    else if (a === '--attribution') lic.attribution = val();
    else if (a === '--license-note') lic.note = val();
    else if (a === '--checked') lic.checked = val();
    else if (a === '--vehicle') o.vehicleFile = val();
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else pos.push(a);
  }
  if (pos.length !== 2) throw new Error('usage: node tools/fbx-to-glb/optimize.mjs <id> <in.glb> [--kind k] [--out dir] [--budgets a,b,c] [--lod-step f] [--textures a,b,c] [--no-webp] [--no-textures] [--chain] [--draco] [--name text] [--blueprint id] [--source text] [--license id --author text --source-page url --checked date [--license-url url] [--attribution text] [--license-note text]] [--vehicle file.json] [--deny regex]');
  o.id = validateId(pos[0]);
  o.input = pos[1];
  if (o.kind && !KINDS[o.kind]) throw new Error(`--kind must be one of ${Object.keys(KINDS).join(', ')}`);
  if (!(o.lodStep > 0 && o.lodStep <= 1)) throw new Error('--lod-step must be above 0 and at most 1');
  o.budgets ||= o.kind ? KINDS[o.kind].budgets : DEFAULTS.budgets;
  o.textures ||= o.kind ? KINDS[o.kind].textures : DEFAULTS.textures;
  if (o.vehicleFile) o.vehicle = JSON.parse(readFileSync(o.vehicleFile, 'utf8'));
  if (Object.keys(lic).length) {
    if (!lic.id) throw new Error('--license is needed with --author, --source-page or --attribution');
    o.license = lic;
    if (!o.source) o.source = lic.sourcePage;
  }
  if (!PRESETS[o.id] && !o.name && !o.license && !o.vehicle) throw new Error(`"${o.id}" is not one of ${Object.keys(PRESETS).join(', ')}; pass --name and --blueprint or --source`);
  return o;
}

function countTriangles(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const mode = p.getMode();
      const count = p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount();
      if (mode === 4) n += count / 3;
      else if (mode === 5 || mode === 6) n += Math.max(0, count - 2);
    }
  }
  return n;
}

// Fallback reduction per primitive with meshoptimizer directly, for meshes
// whose UV or normal seams stop the regular pass: "permissive" may collapse
// across seams, "sloppy" ignores topology. Returns the largest error in
// metres (meshoptimizer's relative error times the primitive's size).
function reduce(doc, fn, simplifier, factor, mode) {
  let worst = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      if (prim.getMode() !== 4 || !idx || !pos) continue;
      const indices = Uint32Array.from(idx.getArray());
      const positions = pos.getArray() instanceof Float32Array ? pos.getArray() : Float32Array.from(pos.getArray());
      const target = Math.max(3, Math.floor((indices.length * factor) / 3) * 3);
      const [out, error] = mode === 'sloppy'
        ? simplifier.simplifySloppy(indices, positions, 3, null, target, 1)
        : simplifier.simplify(indices, positions, 3, target, 1, ['Permissive']);
      worst = Math.max(worst, error * simplifier.getScale(positions, 3));
      if (!out.length) { prim.dispose(); continue; }
      idx.setArray(pos.getCount() > 65535 ? out : Uint16Array.from(out));
      fn.compactPrimitive(prim);
    }
    if (!mesh.listPrimitives().length) for (const node of mesh.listParents()) if (node.propertyType === 'Node') node.setMesh(null);
  }
  return worst;
}

// Wheel names, a root node named after the model, and the name filter.
function prepare(doc, o, fn, log) {
  const root = doc.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  const re = denyPattern(o.deny);
  const removed = [];
  if (re) {
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (re.test(node.getName()) || (mesh && re.test(mesh.getName()))) {
        removed.push(`node ${node.getName()}`);
        node.dispose();
      }
    }
    for (const mat of root.listMaterials()) {
      if (re.test(mat.getName())) {
        for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) if (p.getMaterial() === mat) p.dispose();
        removed.push(`material ${mat.getName()}`);
        mat.dispose();
      }
    }
    for (const tex of root.listTextures()) {
      if (re.test(tex.getName()) || re.test(tex.getURI())) removed.push(`texture ${tex.getName() || tex.getURI()} (left in place: used by a kept material)`);
    }
  }
  for (const r of removed) log(`removed ${r}`);

  const wheelNodes = root.listNodes().filter((n) => n.getMesh() && (n.getExtras()?.dw_wheel || /^wheel_\d+$/.test(n.getName())));
  const centres = wheelNodes.map((n, key) => {
    const b = fn.getBounds(n);
    return { key, node: n, centre: b.min.map((v, i) => (v + b.max[i]) / 2), radius: (b.max[1] - b.min[1]) / 2 };
  });
  const names = nameWheels(centres);
  const wheels = [];
  for (const c of centres) {
    const name = names.get(c.key);
    c.node.setName(name);
    c.node.getMesh().setName(name);
    const extras = { ...c.node.getExtras() };
    delete extras.dw_wheel;
    c.node.setExtras(extras);
    wheels.push({ name, centre: c.centre, radius: c.radius });
  }
  wheels.sort((a, b) => a.name.localeCompare(b.name));

  // Vertex colours only carry the paint shading: drop them where they are all
  // white, and drop texture coordinates from the untextured paint material.
  let paint = null;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const col = prim.getAttribute('COLOR_0');
      if (mat && /^paint/.test(mat.getName())) {
        if (!mat.getBaseColorTexture() && prim.getAttribute('TEXCOORD_0')) prim.setAttribute('TEXCOORD_0', null);
        paint ||= { material: mat.getName(), colour: mat.getBaseColorFactor().slice(0, 3).map((v) => Math.round(v * 1e4) / 1e4), shade: Boolean(col) };
        continue;
      }
      if (col) {
        const a = col.getArray();
        const n = col.getElementSize();
        let white = true;
        const norm = col.getNormalized() ? (a instanceof Uint8Array ? 255 : a instanceof Uint16Array ? 65535 : 1) : 1;
        for (let i = 0; i < a.length && white; i++) if (i % n < 3 && a[i] / norm < 0.995) white = false;
        if (white) prim.setAttribute('COLOR_0', null);
      }
    }
  }

  const top = doc.createNode(o.id);
  for (const child of scene.listChildren()) top.addChild(child);
  scene.addChild(top);
  return { wheels, removed, paint };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const log = (m) => console.log(`[optimize] ${m}`);
  const { core, ext, fn, mo, sharp } = await deps();
  await mo.MeshoptEncoder.ready;
  await mo.MeshoptDecoder.ready;
  await mo.MeshoptSimplifier.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': mo.MeshoptDecoder,
    'meshopt.encoder': mo.MeshoptEncoder,
  });
  let draco3d = null;
  if (o.draco) {
    try { draco3d = (await import('draco3dgltf')).default; } catch {
      throw new Error('--draco needs the draco3dgltf package: npm install --prefix tools/fbx-to-glb draco3dgltf');
    }
    io.registerDependencies({ 'draco3d.encoder': await draco3d.createEncoderModule() });
  }
  if (!sharp) log('sharp is not installed: textures are kept at their source size and format');

  const doc = await io.read(o.input);
  doc.setLogger(new core.Logger(core.Logger.Verbosity.WARN));
  const { wheels, paint } = prepare(doc, o, fn, log);
  if (o.textures0) {
    const n = doc.getRoot().listTextures().length;
    for (const t of doc.getRoot().listTextures()) t.dispose();
    log(`dropped ${n} texture${n === 1 ? '' : 's'}`);
  }
  await doc.transform(fn.dedup(), fn.prune(), fn.resample(), fn.weld());
  const base = await io.writeBinary(doc);
  const source = countTriangles(doc);
  log(`source: ${source} triangles, ${wheels.length} wheels${wheels.length ? ` (${wheels.map((w) => w.name).join(', ')})` : ''}`);

  const plan = planLods(source, o.budgets, o.textures, o.lodStep);
  const results = [];
  let bounds = null;
  mkdirSync(resolve(o.out, o.id), { recursive: true });
  let from = { bytes: base, triangles: source };
  for (const step of plan) {
    let ratio = o.chain ? Math.min(1, step.target / from.triangles) : step.ratio;
    let error = 0.01;
    let lodDoc = null;
    let tris = Infinity;
    let method = ratio < 1 ? 'simplify' : 'none';
    for (let attempt = 0; attempt < 6 && tris > step.budget; attempt++) {
      lodDoc = await io.readBinary(from.bytes);
      lodDoc.setLogger(new core.Logger(core.Logger.Verbosity.WARN));
      if (ratio < 1) await lodDoc.transform(fn.simplify({ simplifier: mo.MeshoptSimplifier, ratio, error, lockBorder: false }), fn.prune());
      tris = countTriangles(lodDoc);
      if (tris > step.budget) {
        ratio = nextRatio(ratio, tris, step.budget);
        error = Math.min(1, error * 4);
      }
    }
    if (tris > step.budget) {
      // both fallback passes start from where the regular pass stopped; the one
      // that reaches the budget with the smaller error is kept; when neither
      // does, the sloppy pass goes on from the permissive one's result
      const pass = async (d, n, err, mode) => {
        let factor = step.budget / Math.max(n, 1);
        for (let attempt = 0; attempt < 6 && n > step.budget; attempt++) {
          const before = n;
          err += reduce(d, fn, mo.MeshoptSimplifier, factor * 0.95, mode);
          await d.transform(fn.prune());
          n = countTriangles(d);
          if (n >= before) break;
          factor = step.budget / Math.max(n, 1);
        }
        return { mode, doc: d, tris: n, err };
      };
      const start = await io.writeBinary(lodDoc);
      const tries = [];
      for (const mode of ['permissive', 'sloppy']) {
        const d = await io.readBinary(start);
        d.setLogger(new core.Logger(core.Logger.Verbosity.WARN));
        tries.push(await pass(d, tris, 0, mode));
      }
      const best = pickPass(tries, step.budget) || await pass(tries[0].doc, tries[0].tris, tries[0].err, 'sloppy');
      lodDoc = best.doc;
      tris = best.tris;
      method = best.mode;
      log(`LOD${step.lod}: regular simplification stopped above budget; used the ${method} pass (${tries.map((t) => `${t.mode} ${t.tris} triangles, error ${t.err.toFixed(3)} m`).join('; ')})`);
    }
    if (tris > step.budget) throw new Error(`LOD${step.lod} has ${tris} triangles, over its ${step.budget} budget; raise --budgets or reduce the model first`);
    if (o.chain) from = { bytes: await io.writeBinary(lodDoc), triangles: tris };
    if (step.lod === 0) {
      const b = fn.getBounds(lodDoc.getRoot().getDefaultScene() || lodDoc.getRoot().listScenes()[0]);
      bounds = [b.min, b.max];
    }
    if (sharp && lodDoc.getRoot().listTextures().length) {
      await lodDoc.transform(fn.textureCompress({
        encoder: sharp,
        targetFormat: o.webp ? 'webp' : undefined,
        resize: [step.texture, step.texture],
      }));
    }
    let compression;
    if (o.draco) {
      await lodDoc.transform(fn.draco({ method: 'edgebreaker' }));
      compression = 'KHR_draco_mesh_compression';
    } else {
      await lodDoc.transform(fn.meshopt({ encoder: mo.MeshoptEncoder, level: 'medium' }));
      compression = 'EXT_meshopt_compression';
    }
    lodDoc.getRoot().getAsset().generator = 'Drive Assets model pipeline';
    const file = lodFile(o.out, o.id, step.lod);
    const bytes = await io.writeBinary(lodDoc);
    writeFileSync(file, bytes);
    results.push({
      ...step,
      texture: lodDoc.getRoot().listTextures().length ? step.texture : 0,
      file: `${o.id}.lod${step.lod}.glb`,
      triangles: tris,
      bytes: statSync(file).size,
      sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
      compression,
      method,
    });
  }

  const sidecar = buildSidecar({
    id: o.id, name: o.name, kind: o.kind, blueprint: o.blueprint, source: o.source, license: o.license, bounds, wheels, lods: results, paint, vehicle: o.vehicle,
  });
  const sidecarFile = resolve(o.out, o.id, `${o.id}.json`);
  writeFileSync(sidecarFile, `${JSON.stringify(sidecar, null, 1)}\n`);
  const d = sidecar.dimensions;
  log(`size ${d.length} x ${d.width} x ${d.height} m${d.wheelbase ? `, wheelbase ${d.wheelbase} m` : ''}`);
  console.log(`\n${formatTable(results)}\n`);
  log(`wrote ${relative(process.cwd(), resolve(o.out, o.id)) || '.'}/ (${results.length} levels and ${o.id}.json)`);
}

main().catch((e) => {
  console.error(`optimize: ${e.message}`);
  process.exit(1);
});
