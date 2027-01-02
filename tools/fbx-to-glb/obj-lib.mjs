// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Reads Wavefront OBJ and MTL text for the Node preparation step
// (prep-gltf.mjs), so OBJ models such as Quaternius's packs need no Blender:
// one part per object (o) or group (g), one primitive per material (usemtl),
// polygons split into triangles as fans, faces with or without texture
// coordinates and normals, negative (relative) indices. Materials keep their
// diffuse colour (Kd) and opacity (d, or 1 - Tr). No dependencies.
//
// OBJ is y up with no forward axis of its own; prep-gltf.mjs then turns and
// scales the parts as it does for glTF (--forward, --fit ...).

/** Parses MTL text into { name: { colour: [r, g, b], alpha } }. */
export function parseMtl(text) {
  const out = {};
  let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [key, ...rest] = line.split(/\s+/);
    if (key === 'newmtl') { cur = { colour: [0.8, 0.8, 0.8], alpha: 1 }; out[rest.join(' ')] = cur; continue; }
    if (!cur) continue;
    const nums = rest.map(Number);
    if (key === 'Kd' && nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) cur.colour = nums.slice(0, 3);
    else if (key === 'd' && Number.isFinite(nums[0])) cur.alpha = nums[0];
    else if (key === 'Tr' && Number.isFinite(nums[0])) cur.alpha = 1 - nums[0];
  }
  return out;
}

/** The mtllib file names an OBJ text refers to. */
export function mtlLibs(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const m = /^\s*mtllib\s+(.+?)\s*$/.exec(raw);
    if (m) out.push(m[1]);
  }
  return out;
}

/**
 * Parses OBJ text into parts: [{ name, prims: [{ material, attributes: { POSITION, NORMAL?, TEXCOORD_0? }, indices }] }].
 * material is the usemtl name (or null). Vertices are not shared between
 * faces of different materials; within a primitive, identical
 * position/texture/normal triples share one vertex.
 */
export function parseObj(text) {
  const v = [], vt = [], vn = [];
  const parts = [];
  let part = null, prim = null, material = null;
  const startPart = (name) => { part = { name, prims: new Map() }; parts.push(part); prim = null; };
  const usePrim = () => {
    if (!part) startPart('object');
    const key = material ?? '';
    if (!part.prims.has(key)) part.prims.set(key, { material, pos: [], uv: [], nrm: [], indices: [], seen: new Map(), hasUv: null, hasNormal: null });
    prim = part.prims.get(key);
    return prim;
  };
  const ref = (n, len) => {
    const i = Number(n);
    if (!Number.isInteger(i) || i === 0) return -1;
    return i > 0 ? i - 1 : len + i;
  };
  const lines = String(text).split(/\r?\n/);
  for (let ln = 0; ln < lines.length; ln++) {
    let line = lines[ln];
    while (line.endsWith('\\') && ln + 1 < lines.length) line = line.slice(0, -1) + ' ' + lines[++ln];
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    const [key, ...rest] = line.split(/\s+/);
    if (key === 'v') v.push(rest.slice(0, 3).map(Number));
    else if (key === 'vt') vt.push([Number(rest[0]), Number(rest[1] ?? 0)]);
    else if (key === 'vn') vn.push(rest.slice(0, 3).map(Number));
    else if (key === 'o' || key === 'g') startPart(rest.join(' ') || `${key}_${parts.length}`);
    else if (key === 'usemtl') { material = rest.join(' '); prim = null; }
    else if (key === 'f') {
      const p = prim || usePrim();
      const corners = rest.map((c) => {
        const [a, b, n] = c.split('/');
        const iv = ref(a, v.length), it = b ? ref(b, vt.length) : -1, inn = n ? ref(n, vn.length) : -1;
        if (iv < 0 || iv >= v.length) throw new Error(`OBJ line ${ln + 1}: vertex ${a} is not defined`);
        return [iv, it >= 0 && it < vt.length ? it : -1, inn >= 0 && inn < vn.length ? inn : -1];
      });
      if (corners.length < 3) continue;
      const hasUv = corners.every((c) => c[1] >= 0), hasNormal = corners.every((c) => c[2] >= 0);
      p.hasUv = p.hasUv === null ? hasUv : p.hasUv && hasUv;
      p.hasNormal = p.hasNormal === null ? hasNormal : p.hasNormal && hasNormal;
      const idx = corners.map(([iv, it, inn]) => {
        const k = `${iv}/${it}/${inn}`;
        if (!p.seen.has(k)) {
          p.seen.set(k, p.pos.length / 3);
          p.pos.push(...v[iv]);
          p.uv.push(...(it >= 0 ? [vt[it][0], 1 - vt[it][1]] : [0, 0]));
          p.nrm.push(...(inn >= 0 ? vn[inn] : [0, 0, 0]));
        }
        return p.seen.get(k);
      });
      for (let i = 1; i + 1 < idx.length; i++) p.indices.push(idx[0], idx[i], idx[i + 1]);
    }
  }
  return parts
    .map((pt) => ({
      name: pt.name,
      prims: [...pt.prims.values()].filter((p) => p.indices.length).map((p) => {
        const attributes = { POSITION: Float32Array.from(p.pos) };
        if (p.hasNormal) attributes.NORMAL = Float32Array.from(p.nrm);
        if (p.hasUv) attributes.TEXCOORD_0 = Float32Array.from(p.uv);
        return { material: p.material, attributes, indices: Uint32Array.from(p.indices) };
      }),
    }))
    .filter((pt) => pt.prims.length);
}

/**
 * Builds a glTF Transform document from OBJ parts and MTL materials: one node
 * and mesh per part, one material per MTL entry used (base colour from Kd,
 * linear as Blender writes it; roughness 0.6, not metallic).
 */
export function objDocument(core, parts, mtl = {}) {
  const doc = new core.Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('Scene');
  doc.getRoot().setDefaultScene(scene);
  const mats = new Map();
  const material = (name) => {
    if (!name) return null;
    if (!mats.has(name)) {
      const m = mtl[name] || { colour: [0.8, 0.8, 0.8], alpha: 1 };
      const mat = doc.createMaterial(name).setBaseColorFactor([...m.colour, m.alpha]).setRoughnessFactor(0.6).setMetallicFactor(0);
      if (m.alpha < 1) mat.setAlphaMode('BLEND');
      mats.set(name, mat);
    }
    return mats.get(name);
  };
  const TYPE = { 2: 'VEC2', 3: 'VEC3' };
  for (const pt of parts) {
    const mesh = doc.createMesh(pt.name);
    for (const p of pt.prims) {
      const prim = doc.createPrimitive().setMaterial(material(p.material));
      for (const [sem, arr] of Object.entries(p.attributes)) prim.setAttribute(sem, doc.createAccessor().setType(TYPE[sem === 'TEXCOORD_0' ? 2 : 3]).setArray(arr).setBuffer(buffer));
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(p.indices).setBuffer(buffer));
      mesh.addPrimitive(prim);
    }
    scene.addChild(doc.createNode(pt.name).setMesh(mesh));
  }
  return doc;
}
