// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Pure geometry for the Node preparation step (prep-gltf.mjs), which does for
// glTF and GLB input what the Blender step does: wheels found and given their
// own nodes, everything else joined into one body, the model turned so the
// front faces -z, the origin put on the ground under the middle of the axles,
// scaling to a size and the paint material. No dependencies: prep-gltf.mjs
// reads the file into plain parts, this module changes them, and prep-gltf.mjs
// writes them back.
//
// A part is { name, meshName, prims: [prim] }; a prim is
// { material, attributes: { POSITION: Float32Array, NORMAL?, TEXCOORD_0?, ..., COLOR_0? }, indices: Uint32Array }
// in one frame (metres once scaled, y up, x right, forward -z once turned).
// material is whatever the caller uses to name a material (here a
// gltf-transform Material, or the PAINT marker for the new paint material).

import { DEFAULTS } from './lib.mjs';

export const COLLISION = /^(UCX|UBX|USP|UCP|collision)_/i;
export const LOD_COPY = /_LOD([1-9]\d*)(\.\d+)?$/i;

// --forward names the axis the front faces as the Blender step does, after
// Blender's glTF import (+y is glTF -z, -y is glTF +z), so a sources.json entry
// means the same on both paths. Turn about y that brings that axis to -z.
export const FORWARD_TURN = Object.freeze({ '+x': Math.PI / 2, '-x': -Math.PI / 2, '+y': 0, '-y': Math.PI });

/** Marker for the paint material made by --paint texture. */
export const PAINT = Object.freeze({ paint: true });

const ELEMENT = { POSITION: 3, NORMAL: 3, TANGENT: 4, COLOR_0: 4 };
export const elementSize = (semantic) => ELEMENT[semantic] ?? (/^TEXCOORD_/.test(semantic) ? 2 : 0);

/** Options of prep-gltf.mjs, the same as the Blender step's where they overlap. */
export function parsePrepArgs(argv) {
  const opts = { scale: 'auto', forward: '+x', deny: DEFAULTS.deny, wheel: DEFAULTS.wheel, join: true, rootTransform: true, report: null, fit: null, length: null, height: null, paint: null };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-join') opts.join = false;
    else if (a === '--no-root-transform') opts.rootTransform = false;
    else if (['--scale', '--forward', '--deny', '--wheel', '--report', '--fit', '--length', '--height', '--paint'].includes(a)) {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      opts[a.slice(2)] = argv[++i];
    } else if (a === '--pose') throw new Error('--pose bakes a skinned animation and needs the Blender step (convert.mjs uses it when --pose is given)');
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else pos.push(a);
  }
  if (pos.length !== 2) throw new Error('usage: node tools/fbx-to-glb/prep-gltf.mjs in.(gltf|glb|obj) out.glb [--scale auto|N] [--forward +x|-x|+y|-y] [--deny REGEX] [--wheel REGEX] [--no-join] [--no-root-transform] [--fit L,W,H | --length L | --height H] [--paint material:REGEX|texture:auto|texture:#RRGGBB] [--report FILE]');
  if (!/\.(gltf|glb|obj)$/i.test(pos[0])) throw new Error('the input must be .gltf, .glb or .obj (FBX goes through the Blender step)');
  if (!FORWARD_TURN.hasOwnProperty(opts.forward)) throw new Error('--forward must be +x, -x, +y or -y');
  if (opts.scale !== 'auto' && !(Number(opts.scale) > 0)) throw new Error('--scale must be auto or a positive factor');
  if (opts.fit !== null) {
    const fit = String(opts.fit).split(',').map(Number);
    if (fit.length !== 3 || fit.some((v) => !(v > 0))) throw new Error('--fit needs three positive sizes in metres: length,width,height');
    opts.fit = fit;
  }
  for (const k of ['length', 'height']) {
    if (opts[k] !== null) {
      opts[k] = Number(opts[k]);
      if (!(opts[k] > 0)) throw new Error(`--${k} must be positive`);
    }
  }
  if (['fit', 'length', 'height'].filter((k) => opts[k] !== null).length > 1) throw new Error('use only one of --fit, --length and --height');
  if (opts.paint !== null && !/^(material:.+|texture:(auto|#[0-9a-fA-F]{6}))$/.test(opts.paint)) throw new Error('--paint must be material:REGEX, texture:auto or texture:#RRGGBB');
  return { input: pos[0], output: pos[1], opts };
}

// ---- matrices (4x4, column-major as in glTF) ----

export const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const translation = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scaling = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
export function rotationY(a) {
  const c = Math.cos(a); const s = Math.sin(a);
  // x' = x cos a + z sin a, z' = -x sin a + z cos a
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}
export function multiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const det3 = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

/** Applies a matrix to a prim in place: positions, normals and tangents; flips the winding when the matrix mirrors. */
export function transformPrim(prim, m) {
  const p = prim.attributes.POSITION;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]; const y = p[i + 1]; const z = p[i + 2];
    p[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    p[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    p[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  // normal matrix: inverse transpose of the upper 3x3 (cofactors; the scale drops out on normalising)
  const a = m;
  const n = [
    a[5] * a[10] - a[6] * a[9], a[6] * a[8] - a[4] * a[10], a[4] * a[9] - a[5] * a[8],
    a[2] * a[9] - a[1] * a[10], a[0] * a[10] - a[2] * a[8], a[1] * a[8] - a[0] * a[9],
    a[1] * a[6] - a[2] * a[5], a[2] * a[4] - a[0] * a[6], a[0] * a[5] - a[1] * a[4],
  ];
  const d = det3(m);
  const sign = d < 0 ? -1 : 1;
  const nrm = prim.attributes.NORMAL;
  if (nrm) {
    for (let i = 0; i < nrm.length; i += 3) {
      const x = nrm[i]; const y = nrm[i + 1]; const z = nrm[i + 2];
      let nx = (n[0] * x + n[1] * y + n[2] * z) * sign;
      let ny = (n[3] * x + n[4] * y + n[5] * z) * sign;
      let nz = (n[6] * x + n[7] * y + n[8] * z) * sign;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      nrm[i] = nx; nrm[i + 1] = ny; nrm[i + 2] = nz;
    }
  }
  const tan = prim.attributes.TANGENT;
  if (tan) {
    for (let i = 0; i < tan.length; i += 4) {
      const x = tan[i]; const y = tan[i + 1]; const z = tan[i + 2];
      const tx = m[0] * x + m[4] * y + m[8] * z;
      const ty = m[1] * x + m[5] * y + m[9] * z;
      const tz = m[2] * x + m[6] * y + m[10] * z;
      const len = Math.hypot(tx, ty, tz) || 1;
      tan[i] = tx / len; tan[i + 1] = ty / len; tan[i + 2] = tz / len;
      if (d < 0) tan[i + 3] = -tan[i + 3];
    }
  }
  if (d < 0) {
    const ix = prim.indices;
    for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 2]; ix[i + 2] = t; }
  }
  return prim;
}

/** Bounds [min, max] of prims (only the vertices their indices use). */
export function primBounds(prims) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const prim of prims) {
    const p = prim.attributes.POSITION;
    for (const v of prim.indices) {
      for (let k = 0; k < 3; k++) {
        const c = p[v * 3 + k];
        if (c < lo[k]) lo[k] = c;
        if (c > hi[k]) hi[k] = c;
      }
    }
  }
  return [lo, hi];
}
const centreOf = ([lo, hi]) => lo.map((v, i) => (v + hi[i]) / 2);
export const triangleCount = (prims) => prims.reduce((n, p) => n + p.indices.length / 3, 0);

/** Extra scale for units: a model over 40 m was read in centimetres, one under 0.2 m is too small. */
export function unitFactor(largest, scale = 'auto') {
  if (scale !== 'auto') return { factor: Number(scale), warning: null };
  if (largest > 40) return { factor: 0.01, warning: `largest size ${largest.toFixed(1)} looks like centimetres; scaled by 0.01` };
  if (largest < 0.2) return { factor: 100, warning: `largest size ${largest.toFixed(3)} looks too small; scaled by 100` };
  return { factor: 1, warning: null };
}

/**
 * Groups wheel parts into wheels by the distance between their centres
 * (tyre, rim and hub of one wheel are separate parts in many packs).
 * items: [{ key, bounds }]; returns [{ keys, bounds }].
 */
export function clusterWheels(items, gap) {
  const clusters = [];
  for (const it of items) {
    const c = centreOf(it.bounds);
    const hit = clusters.find((cl) => Math.hypot(cl.c[0] - c[0], cl.c[1] - c[1], cl.c[2] - c[2]) < gap);
    if (hit) {
      hit.keys.push(it.key);
      hit.bounds = [hit.bounds[0].map((v, i) => Math.min(v, it.bounds[0][i])), hit.bounds[1].map((v, i) => Math.max(v, it.bounds[1][i]))];
    } else clusters.push({ c, keys: [it.key], bounds: [it.bounds[0].slice(), it.bounds[1].slice()] });
  }
  return clusters.map(({ keys, bounds }) => ({ keys, bounds }));
}

/**
 * Wheels that do not reach the ground (a spare wheel on a tailgate or a
 * roof): their lowest point is more than half their radius above the lowest
 * wheel's. They stay with the body. Returns { wheels, lifted }.
 */
export function splitLiftedWheels(clusters) {
  if (!clusters.length) return { wheels: [], lifted: [] };
  const ground = Math.min(...clusters.map((c) => c.bounds[0][1]));
  const wheels = [];
  const lifted = [];
  for (const c of clusters) {
    const radius = (c.bounds[1][1] - c.bounds[0][1]) / 2;
    (c.bounds[0][1] - ground > radius * 0.5 ? lifted : wheels).push(c);
  }
  return { wheels, lifted };
}

/** Scale per axis [x width, y height, z length] for --fit L,W,H, --length or --height. */
export function fitScales(size, { fit = null, length = null, height = null } = {}) {
  if (fit) return [fit[1] / size[0], fit[2] / size[1], fit[0] / size[2]];
  if (length) { const k = length / size[2]; return [k, k, k]; }
  if (height) { const k = height / size[1]; return [k, k, k]; }
  return null;
}

const semKey = (prim) => Object.keys(prim.attributes).sort().join(',');

/** Joins prims that share a material and the same attributes into one prim each. */
export function joinPrims(prims) {
  const groups = new Map();
  for (const p of prims) {
    if (!p.indices.length) continue;
    let byMat = groups.get(p.material);
    if (!byMat) groups.set(p.material, byMat = new Map());
    const k = semKey(p);
    if (!byMat.has(k)) byMat.set(k, []);
    byMat.get(k).push(p);
  }
  const out = [];
  for (const byMat of groups.values()) {
    for (const list of byMat.values()) {
      if (list.length === 1) { out.push(list[0]); continue; }
      const verts = list.reduce((n, p) => n + p.attributes.POSITION.length / 3, 0);
      const attributes = {};
      for (const sem of Object.keys(list[0].attributes)) {
        const arr = new Float32Array(verts * elementSize(sem));
        let o = 0;
        for (const p of list) { arr.set(p.attributes[sem], o); o += p.attributes[sem].length; }
        attributes[sem] = arr;
      }
      const indices = new Uint32Array(list.reduce((n, p) => n + p.indices.length, 0));
      let io = 0;
      let base = 0;
      for (const p of list) {
        for (let i = 0; i < p.indices.length; i++) indices[io + i] = p.indices[i] + base;
        io += p.indices.length;
        base += p.attributes.POSITION.length / 3;
      }
      out.push({ material: list[0].material, attributes, indices });
    }
  }
  return out;
}

/**
 * The new names for materials under --paint material:<regex>: the first match
 * becomes paint, later ones paint.2, paint.3, ...; any other material whose
 * name starts with "paint" (packs often name every colour paintRed,
 * paintWhite, ...) becomes fixed_<name>, because the apps repaint every
 * material whose name starts with the paint material's. names: [string].
 */
export function paintNames(names, pattern) {
  const rx = pattern ? new RegExp(pattern, 'i') : null;
  const out = new Map();
  let n = 0;
  for (const name of names) {
    if (rx && rx.test(name)) { n++; out.set(name, n === 1 ? 'paint' : `paint.${n}`); } else if (/^paint/i.test(name)) out.set(name, `fixed_${name}`);
  }
  if (rx && !n) throw new Error(`no material matches --paint material:${pattern}`);
  return out;
}

// ---- --paint texture ----

export function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }

/** Hue in degrees, saturation and value of an sRGB colour (0..1). */
export function rgbToHsv([r, g, b]) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = (((g - b) / d) % 6 + 6) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h * 60, mx > 1e-6 ? d / mx : 0, mx];
}

const LUMA = [0.2126, 0.7152, 0.0722];
const luma = (c) => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];

function triArea(p, a, b, c) {
  const ux = p[b * 3] - p[a * 3]; const uy = p[b * 3 + 1] - p[a * 3 + 1]; const uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3]; const vy = p[c * 3 + 1] - p[a * 3 + 1]; const vz = p[c * 3 + 2] - p[a * 3 + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}

/**
 * Moves the triangles of a texture atlas painted in one colour (the largest
 * saturated colour for "auto", or the hue of #rrggbb) to a new prim with the
 * PAINT material, keeping their light-to-dark shading in COLOR_0, as the
 * Blender step does. sampler(prim) gives a function (u, v) -> [r, g, b] in
 * sRGB 0..1 reading the prim's base colour texture, or null when it has none;
 * uvSet(prim) names its texture coordinates. Changes the parts in place and
 * returns { hue, faces, colour } (colour linear, for the paint material).
 */
export function paintByTexture(parts, spec, sampler, uvSet = () => 'TEXCOORD_0') {
  const faces = [];
  for (const part of parts) {
    for (const prim of part.prims) {
      const sample = sampler(prim);
      const uv = prim.attributes[uvSet(prim)];
      if (!sample || !uv) continue;
      const p = prim.attributes.POSITION;
      for (let t = 0; t < prim.indices.length; t += 3) {
        const v = [prim.indices[t], prim.indices[t + 1], prim.indices[t + 2]];
        const cols = v.map((i) => sample(uv[i * 2], uv[i * 2 + 1]));
        const mean = [0, 1, 2].map((k) => (cols[0][k] + cols[1][k] + cols[2][k]) / 3);
        faces.push({ prim, t, cols, mean, area: triArea(p, ...v) });
      }
    }
  }
  if (!faces.length) throw new Error('--paint texture needs a textured model');
  const hsv = faces.map((f) => rgbToHsv(f.mean));
  let target;
  if (spec === 'auto') {
    const w = new Array(18).fill(0);
    let any = false;
    faces.forEach((f, i) => { const [h, s, v] = hsv[i]; if (s > 0.25 && v > 0.15) { w[Math.round(h / 20) % 18] += f.area; any = true; } });
    if (!any) throw new Error('--paint texture:auto found no saturated colour');
    target = w.indexOf(Math.max(...w)) * 20;
  } else {
    target = rgbToHsv([1, 3, 5].map((i) => parseInt(spec.slice(i, i + 2), 16) / 255))[0];
  }
  const match = hsv.map(([h, s, v]) => Math.abs((((h - target + 180) % 360) + 360) % 360 - 180) <= 15 && s > 0.2 && v > 0.1);
  const hits = faces.filter((_, i) => match[i]);
  if (!hits.length) throw new Error('no faces match the paint colour');
  const lums = hits.map((f) => f.cols.map((c) => luma(c.map(srgbToLinear))));
  const top = Math.max(...lums.flat()) || 1;
  const areaSum = hits.reduce((s, f) => s + f.area, 0) || 1;
  const meanCol = [0, 1, 2].map((k) => hits.reduce((s, f) => s + f.mean[k] * f.area, 0) / areaSum).map(srgbToLinear);
  const ref = luma(meanCol) || 1;
  const colour = meanCol.map((c) => Math.min(1, Math.max(0, (c * top) / ref)));

  // split each prim: painted triangles go to a new prim, unwelded, with their shade per corner
  const byPrim = new Map();
  hits.forEach((f, i) => { if (!byPrim.has(f.prim)) byPrim.set(f.prim, []); byPrim.get(f.prim).push({ t: f.t, shade: lums[i].map((l) => Math.min(1, Math.max(0.05, l / top))) }); });
  for (const part of parts) {
    const extra = [];
    for (const prim of part.prims) {
      const list = byPrim.get(prim);
      if (!list) continue;
      const painted = new Set(list.map((x) => x.t));
      const n = list.length * 3;
      const attributes = {};
      for (const sem of Object.keys(prim.attributes)) {
        if (/^TEXCOORD_/.test(sem) || sem === 'COLOR_0') continue;
        attributes[sem] = new Float32Array(n * elementSize(sem));
      }
      attributes.COLOR_0 = new Float32Array(n * 4);
      list.forEach(({ t, shade }, j) => {
        for (let c = 0; c < 3; c++) {
          const src = prim.indices[t + c];
          const dst = j * 3 + c;
          for (const sem of Object.keys(attributes)) {
            if (sem === 'COLOR_0') continue;
            const e = elementSize(sem);
            for (let k = 0; k < e; k++) attributes[sem][dst * e + k] = prim.attributes[sem][src * e + k];
          }
          attributes.COLOR_0.set([shade[c], shade[c], shade[c], 1], dst * 4);
        }
      });
      extra.push({ material: PAINT, attributes, indices: Uint32Array.from({ length: n }, (_, i) => i) });
      const keep = [];
      for (let t = 0; t < prim.indices.length; t += 3) if (!painted.has(t)) keep.push(prim.indices[t], prim.indices[t + 1], prim.indices[t + 2]);
      prim.indices = Uint32Array.from(keep);
    }
    part.prims = part.prims.filter((p) => p.indices.length).concat(extra);
  }
  return { hue: Math.round(target * 10) / 10, faces: hits.length, colour: colour.map((c) => Math.round(c * 1e4) / 1e4) };
}

/**
 * Splits prims into the triangles left and right of x = midX (by each
 * triangle's centre): [leftPrims, rightPrims], each prim keeping only the
 * vertices its triangles use.
 */
export function splitAtX(prims, midX) {
  const out = [[], []];
  for (const prim of prims) {
    const p = prim.attributes.POSITION;
    const lists = [[], []];
    for (let t = 0; t < prim.indices.length; t += 3) {
      const i = prim.indices;
      const x = (p[i[t] * 3] + p[i[t + 1] * 3] + p[i[t + 2] * 3]) / 3;
      lists[x < midX ? 0 : 1].push(i[t], i[t + 1], i[t + 2]);
    }
    lists.forEach((tri, side) => {
      if (!tri.length) return;
      const map = new Map();
      const indices = Uint32Array.from(tri, (v) => { if (!map.has(v)) map.set(v, map.size); return map.get(v); });
      const attributes = {};
      for (const [sem, arr] of Object.entries(prim.attributes)) {
        const e = elementSize(sem);
        const outArr = new Float32Array(map.size * e);
        for (const [src, dst] of map) for (let k = 0; k < e; k++) outArr[dst * e + k] = arr[src * e + k];
        attributes[sem] = outArr;
      }
      out[side].push({ material: prim.material, attributes, indices });
    });
  }
  return out;
}

/**
 * The geometry steps after reading and cleaning: units, turning, wheels,
 * joining, origin and size. parts: [{ name, meshName, prims }] in the file's
 * frame with node transforms applied. Returns { nodes, report }: nodes are
 * [{ name, translation, prims, wheel }], the body first; a wheel's prims are
 * about its centre and its translation places that centre.
 */
export function arrange(parts, opts, report = { warnings: [] }) {
  const all = () => parts.flatMap((p) => p.prims);
  if (!triangleCount(all())) throw new Error('nothing left to export');
  // units
  const [lo0, hi0] = primBounds(all());
  const largest = Math.max(...hi0.map((v, i) => v - lo0[i]));
  const { factor, warning } = unitFactor(largest, opts.scale ?? 'auto');
  if (warning) report.warnings.push(warning);
  report.scale = factor;
  report.forward = opts.forward ?? '+x';
  const turn = multiply(rotationY(FORWARD_TURN[report.forward]), scaling(factor, factor, factor));
  for (const p of all()) transformPrim(p, turn);

  // wheels: by name, grouped by position (tyre + rim), spare wheels left on the body
  const wheelRe = new RegExp(opts.wheel ?? DEFAULTS.wheel, 'i');
  const [lo1, hi1] = primBounds(all());
  // one object holding the wheels of both sides (an axle, as in Quaternius's packs) is split at the centre line
  const midX = (lo1[0] + hi1[0]) / 2;
  const quarter = (hi1[0] - lo1[0]) / 4;
  for (let k = parts.length - 1; k >= 0; k--) {
    const part = parts[k];
    if (!part.prims.length || !(wheelRe.test(part.name || '') || wheelRe.test(part.meshName || ''))) continue;
    const [plo, phi] = primBounds(part.prims);
    if (!(plo[0] < midX - quarter && phi[0] > midX + quarter)) continue;
    const sides = splitAtX(part.prims, midX);
    if (!sides[0].length || !sides[1].length) continue;
    parts.splice(k, 1, { ...part, name: `${part.name}.left`, prims: sides[0] }, { ...part, name: `${part.name}.right`, prims: sides[1] });
    report.warnings.push(`split ${part.name}, which holds the wheels of both sides, at the centre line`);
  }
  const candidates = parts.map((p, key) => ({ key, part: p })).filter(({ part }) => part.prims.length && (wheelRe.test(part.name || '') || wheelRe.test(part.meshName || '')));
  const clusters = clusterWheels(candidates.map(({ key, part }) => ({ key, bounds: primBounds(part.prims) })), Math.max(0.15, 0.04 * (hi1[2] - lo1[2])));
  const { wheels, lifted } = splitLiftedWheels(clusters);
  for (const c of lifted) report.warnings.push(`wheel ${c.keys.map((k) => parts[k].name).join(' + ')} does not reach the ground; kept with the body`);
  const wheelKeys = new Set(wheels.flatMap((c) => c.keys));
  if (!wheels.length) report.warnings.push('no wheels found; origin uses the bounding box centre');

  let wheelNodes = wheels.map((c, i) => ({ name: `wheel_${i}`, wheel: true, prims: joinPrims(c.keys.flatMap((k) => parts[k].prims)), sources: c.keys.map((k) => parts[k].name) }));
  const bodyParts = parts.filter((_, k) => !wheelKeys.has(k) && parts[k].prims.length);
  let bodyNodes = opts.join === false
    ? bodyParts.map((p, i) => ({ name: bodyParts.length === 1 ? 'body' : (p.name || `part_${i}`), wheel: false, prims: joinPrims(p.prims) }))
    : [{ name: 'body', wheel: false, prims: joinPrims(bodyParts.flatMap((p) => p.prims)) }];
  bodyNodes = bodyNodes.filter((n) => n.prims.length);
  const nodes = () => [...bodyNodes, ...wheelNodes];
  const every = () => nodes().flatMap((n) => n.prims);

  // origin: on the ground under the middle of the axles, or the bounds centre
  const [lo, hi] = primBounds(every());
  let cx; let cz;
  if (wheelNodes.length) {
    const cs = wheelNodes.map((w) => centreOf(primBounds(w.prims)));
    cx = (Math.min(...cs.map((c) => c[0])) + Math.max(...cs.map((c) => c[0]))) / 2;
    cz = (Math.min(...cs.map((c) => c[2])) + Math.max(...cs.map((c) => c[2]))) / 2;
  } else { cx = (lo[0] + hi[0]) / 2; cz = (lo[2] + hi[2]) / 2; }
  const shift = translation(-cx, -lo[1], -cz);
  for (const p of every()) transformPrim(p, shift);

  // size: the body per axis, wheels keep their round shape and move with the body
  const [flo, fhi] = primBounds(every());
  const s = fitScales(fhi.map((v, i) => v - flo[i]), opts);
  if (s) {
    const [sx, sy, sz] = s;
    for (const n of bodyNodes) for (const p of n.prims) transformPrim(p, scaling(sx, sy, sz));
    for (const w of wheelNodes) {
      const c = centreOf(primBounds(w.prims));
      const m = multiply(translation(c[0] * sx, c[1] * sy, c[2] * sz), multiply(scaling(sx, sy, sy), translation(-c[0], -c[1], -c[2])));
      for (const p of w.prims) transformPrim(p, m);
    }
    const ground = primBounds(every())[0][1];
    for (const p of every()) transformPrim(p, translation(0, -ground, 0));
    report.fit = { scale: s.map((v) => Math.round(v * 1e4) / 1e4) };
  }

  // each wheel about its own centre
  wheelNodes = wheelNodes.map((w) => {
    const c = centreOf(primBounds(w.prims));
    for (const p of w.prims) transformPrim(p, translation(-c[0], -c[1], -c[2]));
    return { ...w, translation: c };
  });
  bodyNodes = bodyNodes.map((n) => ({ ...n, translation: [0, 0, 0] }));
  const [bmin, bmax] = primBounds(nodes().flatMap((n) => n.prims.map((p) => shifted(p, n.translation))));
  report.bounds = { min: bmin, max: bmax };
  report.objects = nodes().map((n) => ({ name: n.name, wheel: n.wheel, triangles: triangleCount(n.prims), ...(n.sources ? { from: n.sources } : {}) }));
  return { nodes: nodes(), report };
}

// A prim moved by a translation, for bounds only (shares indices).
function shifted(prim, t) {
  const p = prim.attributes.POSITION;
  const q = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) { q[i] = p[i] + t[0]; q[i + 1] = p[i + 1] + t[1]; q[i + 2] = p[i + 2] + t[2]; }
  return { indices: prim.indices, attributes: { POSITION: q } };
}
