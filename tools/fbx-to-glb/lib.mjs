// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Pure helpers for the model pipeline (FBX, glTF, GLB or OBJ in; glb levels
// of detail out): options, level-of-detail planning, wheel naming, name
// filters, licences, the sidecar, the manifest, the summary table and the
// checks for real vehicle models (metadata, scale, part names, source file).
// No dependencies, so the tests run without installing anything.

import { join } from 'node:path';

export const DEFAULTS = Object.freeze({
  budgets: [20000, 6000, 1500],
  textures: [1024, 512, 256],
  deny: 'badge|logo|emblem|decal|brand|plate',
  wheel: '^(?!.*steer).*(?<![a-z])(wheel|tire|tyre|rim)',
  outDir: 'vehicles/models',
  lodStep: 0.5,
});

// Road-user kinds a model can stand for, the class it is labelled with in
// segmentation and lidar, and per-level triangle and texture budgets sized
// for phones.
const CAR = { class: 'vehicle', budgets: [8000, 3000, 1500], textures: [512, 256, 128] };
const BIG = { class: 'vehicle', budgets: [12000, 4000, 2000], textures: [512, 256, 128] };
const SMALL = { class: 'vehicle', budgets: [4000, 1500, 800], textures: [256, 128, 64] };
const PERSON = { class: 'pedestrian', budgets: [4000, 1500, 800], textures: [256, 128, 64] };
// Aircraft (aircraft/models/) share the road users' budget classes: a drone
// like a two-wheeler, a light plane or helicopter like a car, an airliner like
// a truck. Their class is aircraft.
const air = (k) => ({ ...k, class: 'aircraft' });
export const KINDS = Object.freeze({
  sedan: CAR, suv: CAR, pickup: CAR, van: CAR, police: CAR, taxi: CAR, ambulance: CAR,
  truck: BIG, bus: BIG, firetruck: BIG,
  motorcycle: SMALL, cyclist: SMALL,
  pedestrian: PERSON, child: PERSON,
  drone: air(SMALL), plane: air(CAR), heli: air(CAR), airliner: air(BIG),
});
export const isPersonKind = (kind) => kind === 'pedestrian' || kind === 'child';
export const isAircraftKind = (kind) => KINDS[kind]?.class === 'aircraft';

// Licences a model may carry here: the files are redistributed in a public
// repository and reduced, converted and rendered by other software, so the
// licence must allow redistribution and changes without share-alike terms.
export const LICENSES = Object.freeze({
  'CC0-1.0': { url: 'https://creativecommons.org/publicdomain/zero/1.0/', credit: false },
  'CC-BY-4.0': { url: 'https://creativecommons.org/licenses/by/4.0/', credit: true },
  'CC-BY-3.0': { url: 'https://creativecommons.org/licenses/by/3.0/', credit: true },
  'CC-BY': { url: 'https://github.com/carla-simulator/carla#licenses', credit: true },
  // Works of the US government, such as NASA 3D Resources, which NASA
  // describes as "free and without copyright"; NASA's media guidelines still
  // forbid its insignia and any implied endorsement.
  'Public domain (NASA)': { url: 'https://www.nasa.gov/nasa-brand-center/images-and-media/', credit: false, publicDomain: true },
});

/** Why a licence id cannot be used here, or null when it can. */
export function licenseProblem(id) {
  if (typeof id !== 'string' || !id) return 'no licence';
  if (/(^|-)(NC|ND|SA)(-|$)/i.test(id)) return `${id} has a non-commercial, no-derivatives or share-alike term`;
  if (!LICENSES[id]) return `${id} is not one of ${Object.keys(LICENSES).join(', ')}`;
  return null;
}

// Real vehicle models (docs/real-vehicle-models.md). Own work comes under
// this repository's licence; models by others under CC0 or CC BY.
export const REAL_LICENSES = Object.freeze({
  'AGPL-3.0-or-later': { url: 'https://www.gnu.org/licenses/agpl-3.0.html', credit: true },
  'CC0-1.0': LICENSES['CC0-1.0'],
  'CC-BY-4.0': LICENSES['CC-BY-4.0'],
  'CC-BY-3.0': LICENSES['CC-BY-3.0'],
});

export const BODY_TYPES = Object.freeze([
  'sedan', 'hatchback', 'estate', 'coupe', 'convertible', 'suv', 'crossover', 'pickup', 'van', 'minivan',
  'bus', 'truck', 'motorcycle', 'other',
]);

// Node names with a meaning: parts an app moves or lights up. A name that
// starts with one of these prefixes must be one of the names listed.
export const PART_NAMES = Object.freeze({
  doors: ['door_fl', 'door_fr', 'door_rl', 'door_rr', 'door_sl', 'door_sr', 'door_bl', 'door_br', 'tailgate', 'boot', 'bonnet', 'charge_port', 'fuel_flap'],
  lights: ['headlight_l', 'headlight_r', 'taillight_l', 'taillight_r', 'brake_l', 'brake_r', 'brake_c',
    'indicator_fl', 'indicator_fr', 'indicator_rl', 'indicator_rr', 'reverse_l', 'reverse_r', 'fog_fl', 'fog_fr', 'fog_rl', 'fog_rr'],
  mirrors: ['mirror_l', 'mirror_r'],
  steering: ['steering_wheel'],
});
const PART_SET = new Set(Object.values(PART_NAMES).flat());
const RESERVED_PREFIX = /^(wheel|door|headlight|taillight|brake|indicator|reverse|fog|mirror|collision|steering)_/;
export const COLLISION_NAME = /^collision_[a-z0-9_]+$/;

// Limits for a real vehicle model's source file and collision hulls.
export const REAL_LIMITS = Object.freeze({
  sourceBytes: 20 * 1024 * 1024,
  sourceTriangles: 300000,
  sourceTexture: 4096,
  lodBytes: 300 * 1024,
  collisionHulls: 16,
  collisionVertices: 255,
  collisionTriangles: 1000,
  imageTypes: ['image/png', 'image/jpeg', 'image/webp'],
  extensions: ['KHR_materials_emissive_strength', 'KHR_materials_clearcoat', 'KHR_materials_transmission', 'KHR_materials_ior',
    'KHR_materials_specular', 'KHR_texture_transform', 'KHR_mesh_quantization', 'EXT_texture_webp', 'EXT_meshopt_compression',
    'KHR_draco_mesh_compression'],
});

// Stated against measured size: length, wheelbase and track within 2 % or
// 3 cm; width may be up to 35 cm over (mirrors), height up to 10 cm over
// (roof rails, aerials).
export const SCALE_TOLERANCE = Object.freeze({ relative: 0.02, absolute: 0.03, widthOver: 0.35, heightOver: 0.1 });

/** Why a node name cannot be used in a real vehicle model, or null. */
export function partNameProblem(name) {
  if (typeof name !== 'string' || !name) return 'unnamed node';
  if (WHEEL_NAME.test(name) || PART_SET.has(name) || COLLISION_NAME.test(name)) return null;
  if (RESERVED_PREFIX.test(name) || /^(tailgate|boot|bonnet|charge_port|fuel_flap)/.test(name)) return `${name} uses a reserved part prefix but is not a listed part name`;
  return null;
}

/** Lower case ascii with hyphens, as used in model ids. */
export function slug(text) {
  return String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** The model id for a make, model and year: <make>-<model>-<year>. */
export const realModelId = (make, model, year) => `${slug(make)}-${slug(model)}-${year}`;

const isHttps = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);
const positive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;

/**
 * Checks the metadata a contributor writes for a real vehicle model (the
 * --vehicle file): returns a list of problems.
 */
export function vehicleMetaProblems(m, { year = new Date().getFullYear() } = {}) {
  const p = [];
  if (!m || typeof m !== 'object') return ['no vehicle metadata'];
  for (const k of ['make', 'model', 'bodyType', 'author', 'contributor', 'provenance', 'license', 'licenseUrl']) {
    if (typeof m[k] !== 'string' || !m[k].trim()) p.push(`vehicle metadata has no ${k}`);
  }
  if (!Number.isInteger(m.modelYear) || m.modelYear < 1886 || m.modelYear > year + 1) p.push(`model year ${m.modelYear} is not a year from 1886 to ${year + 1}`);
  if (m.bodyType && !BODY_TYPES.includes(m.bodyType)) p.push(`body type ${m.bodyType} is not one of ${BODY_TYPES.join(', ')}`);
  const d = m.dimensions || {};
  for (const k of ['length', 'width', 'height', 'wheelbase', 'trackFront', 'trackRear']) if (!positive(d[k])) p.push(`stated ${k} is missing or not a positive number of metres`);
  if (positive(d.length) && d.length > 30) p.push(`stated length ${d.length} m is over 30 m (units?)`);
  if (m.mass !== undefined && m.mass !== null && !(positive(m.mass) && m.mass >= 50 && m.mass <= 60000)) p.push(`mass ${m.mass} is not a kerb mass in kilograms (50 to 60000), or null`);
  if (m.license && !REAL_LICENSES[m.license]) p.push(`licence ${m.license} is not one of ${Object.keys(REAL_LICENSES).join(', ')}`);
  if (m.licenseUrl !== undefined && !isHttps(m.licenseUrl)) p.push('licence URL is not an https address');
  if (m.license && m.license !== 'AGPL-3.0-or-later' && !isHttps(m.sourcePage)) p.push(`a ${m.license} model needs the https address of its source page`);
  if (m.sourcePage !== undefined && !isHttps(m.sourcePage)) p.push('source page is not an https address');
  if (typeof m.provenance === 'string' && m.provenance.trim().length < 40) p.push('provenance statement is shorter than 40 characters');
  const mk = m.markings;
  if (!mk || typeof mk !== 'object' || typeof mk.removed !== 'boolean') p.push('markings must say whether badges, logos, wordmarks and plates were removed');
  else if (!mk.removed && !(typeof mk.rights === 'string' && mk.rights.trim().length >= 20 && isHttps(mk.rightsUrl))) p.push('markings kept: a rights statement and the https address of the proof are needed');
  return p;
}

// Compares the stated dimensions with the measured ones.
export function scaleProblems(stated, measured, tol = SCALE_TOLERANCE) {
  const p = [];
  const t = (v) => Math.max(tol.absolute, Math.abs(v) * tol.relative);
  for (const k of ['length', 'wheelbase', 'trackFront', 'trackRear']) {
    if (!positive(stated?.[k])) continue;
    if (!positive(measured?.[k])) { p.push(`measured ${k} is missing`); continue; }
    if (Math.abs(measured[k] - stated[k]) > t(stated[k])) p.push(`${k} measures ${measured[k]} m, stated ${stated[k]} m (tolerance ${t(stated[k]).toFixed(3)} m)`);
  }
  for (const [k, over] of [['width', tol.widthOver], ['height', tol.heightOver]]) {
    if (!positive(stated?.[k])) continue;
    if (!positive(measured?.[k])) { p.push(`measured ${k} is missing`); continue; }
    if (measured[k] < stated[k] - t(stated[k]) || measured[k] > stated[k] + over + t(stated[k])) {
      p.push(`${k} measures ${measured[k]} m, stated ${stated[k]} m (allowed ${(stated[k] - t(stated[k])).toFixed(3)} to ${(stated[k] + over + t(stated[k])).toFixed(3)} m)`);
    }
  }
  return p;
}

/** True when every vertex lies on or behind every face plane (a closed convex hull). */
export function isConvex(positions, indices, tolerance = 1e-4) {
  const v = (i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
  const n = positions.length / 3;
  if (n < 4 || indices.length < 12) return false;
  let cx = 0; let cy = 0; let cz = 0;
  for (let i = 0; i < n; i++) { cx += positions[i * 3]; cy += positions[i * 3 + 1]; cz += positions[i * 3 + 2]; }
  const c = [cx / n, cy / n, cz / n];
  let size = 0;
  for (let i = 0; i < n; i++) size = Math.max(size, Math.hypot(positions[i * 3] - c[0], positions[i * 3 + 1] - c[1], positions[i * 3 + 2] - c[2]));
  const tol = tolerance * Math.max(size, 1e-9);
  for (let f = 0; f < indices.length; f += 3) {
    const a = v(indices[f]); const b = v(indices[f + 1]); const d = v(indices[f + 2]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let nx = u[1] * w[2] - u[2] * w[1]; let ny = u[2] * w[0] - u[0] * w[2]; let nz = u[0] * w[1] - u[1] * w[0];
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) continue;
    nx /= len; ny /= len; nz /= len;
    // face the plane away from the centre, whatever the winding
    if ((c[0] - a[0]) * nx + (c[1] - a[1]) * ny + (c[2] - a[2]) * nz > 0) { nx = -nx; ny = -ny; nz = -nz; }
    for (let i = 0; i < n; i++) {
      if ((positions[i * 3] - a[0]) * nx + (positions[i * 3 + 1] - a[1]) * ny + (positions[i * 3 + 2] - a[2]) * nz > tol) return false;
    }
  }
  return true;
}

/**
 * Checks a real vehicle model's source file, from what was read back:
 * { version, bytes, triangles, extensions, nodes: [names], materials: [names],
 *   images: [{ mimeType, width, height }], animations, skins, cameras,
 *   collision: [{ name, vertices, triangles, convex, material }] }.
 */
export function checkSource(s) {
  const p = [];
  const L = REAL_LIMITS;
  if (s.version !== '2.0') p.push(`source is glTF ${s.version}, not 2.0`);
  if (s.bytes > L.sourceBytes) p.push(`source is ${(s.bytes / 1048576).toFixed(1)} MB, over ${L.sourceBytes / 1048576} MB`);
  if (s.triangles > L.sourceTriangles) p.push(`source has ${s.triangles} triangles, over ${L.sourceTriangles}`);
  for (const e of s.extensions || []) if (!L.extensions.includes(e)) p.push(`source uses ${e}, which is not an allowed extension`);
  if (s.animations) p.push('source has animations; parts move from their pivots instead');
  if (s.skins) p.push('source has skins');
  if (s.cameras) p.push('source has cameras');
  for (const img of s.images || []) {
    if (!L.imageTypes.includes(img.mimeType)) p.push(`source image type ${img.mimeType || 'unknown'} is not PNG, JPEG or WebP`);
    if (img.width > L.sourceTexture || img.height > L.sourceTexture) p.push(`source texture ${img.width}x${img.height} is over ${L.sourceTexture} px`);
  }
  for (const n of s.nodes || []) { const np = partNameProblem(n); if (np) p.push(np); }
  const bad = deniedNames(s.nodes || []).concat(deniedNames(s.materials || []));
  if (bad.length) p.push(`source names match the name filter: ${[...new Set(bad)].join(', ')}`);
  if (!(s.materials || []).some((m) => /^paint/.test(m))) p.push('source has no paint material');
  const wheels = (s.nodes || []).filter((n) => WHEEL_NAME.test(n));
  if (wheels.length < 2) p.push('source has fewer than two wheel nodes named wheel_<axle><side>');
  const hulls = s.collision || [];
  if (!hulls.length) p.push('source has no collision_ hull');
  if (hulls.length > L.collisionHulls) p.push(`${hulls.length} collision hulls, over ${L.collisionHulls}`);
  let tris = 0;
  for (const h of hulls) {
    tris += h.triangles;
    if (h.vertices > L.collisionVertices) p.push(`${h.name} has ${h.vertices} vertices, over ${L.collisionVertices}`);
    if (!h.convex) p.push(`${h.name} is not a closed convex hull`);
    if (h.material && h.material !== 'collision') p.push(`${h.name} uses material ${h.material}; collision hulls have no material or one named collision`);
  }
  if (tris > L.collisionTriangles) p.push(`collision hulls have ${tris} triangles, over ${L.collisionTriangles}`);
  return p;
}

// Intended inputs. Display names are generic; the blueprint id is the source.
export const PRESETS = Object.freeze({
  'delivery-truck': { name: 'Delivery truck', blueprint: 'vehicle.carlacola.actors' },
  'fire-truck': { name: 'Fire truck', blueprint: 'vehicle.firetruck.actors' },
  'mining-truck': { name: 'Mining truck', blueprint: 'vehicle.miningtruck.miningtruck' },
});

export const LICENSE = Object.freeze({
  id: 'CC-BY',
  note: 'CARLA states "CC-BY License" for its assets without a version number.',
  statement: 'https://github.com/carla-simulator/carla#licenses',
});

export const AUTHOR = 'Abdul, Hashim';

export function validateId(id) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) {
    throw new Error(`model id "${id}" must be lower case letters, digits and dashes`);
  }
  return id;
}

export function parseList(text, count, label) {
  const out = String(text).split(',').map((s) => Number(s.trim()));
  if (out.length !== count || out.some((n) => !Number.isFinite(n) || n <= 0 || !Number.isInteger(n))) {
    throw new Error(`${label} needs ${count} positive whole numbers separated by commas, got "${text}"`);
  }
  return out;
}

// One entry per level of detail: its triangle budget, the starting
// simplification ratio from the source count, and the texture size.
// Each level aims at most lodStep times the triangles of the one before
// (its target), so a model already under the budgets still gets lighter
// levels where simplifying keeps its shape; the budget is the hard limit.
export function planLods(sourceTriangles, budgets = DEFAULTS.budgets, textures = DEFAULTS.textures, lodStep = DEFAULTS.lodStep) {
  if (!(sourceTriangles > 0)) throw new Error('the model has no triangles');
  if (budgets.length !== textures.length) throw new Error('budgets and texture sizes need the same count');
  for (let i = 1; i < budgets.length; i++) {
    if (budgets[i] > budgets[i - 1]) throw new Error(`LOD${i} budget ${budgets[i]} is above LOD${i - 1} budget ${budgets[i - 1]}`);
    if (textures[i] > textures[i - 1]) throw new Error(`LOD${i} texture size ${textures[i]} is above LOD${i - 1} size ${textures[i - 1]}`);
  }
  let prev = sourceTriangles;
  return budgets.map((budget, lod) => {
    const target = Math.min(budget, lod === 0 ? sourceTriangles : Math.max(12, Math.floor(prev * lodStep)));
    prev = target;
    return { lod, budget, target, ratio: Math.min(1, target / sourceTriangles), texture: textures[lod] };
  });
}

// Next ratio to try when a simplification pass landed over budget.
export function nextRatio(ratio, triangles, budget) {
  if (triangles <= budget) return ratio;
  return Math.max(1e-4, ratio * (budget / triangles) * 0.95);
}

// Of the fallback simplification passes tried for one level ({ mode, tris,
// err } each, err in metres), the one that reaches the budget with the
// smaller error; null when none does.
export function pickPass(tries, budget) {
  return tries.filter((t) => t.tris <= budget).sort((a, b) => a.err - b.err)[0] || null;
}

export function denyPattern(pattern = DEFAULTS.deny) {
  if (!pattern) return null;
  return new RegExp(pattern, 'i');
}

export function deniedNames(names, pattern = DEFAULTS.deny) {
  const re = denyPattern(pattern);
  if (!re) return [];
  return [...new Set(names.filter((n) => typeof n === 'string' && re.test(n)))];
}

export function isWheelName(name, pattern = DEFAULTS.wheel) {
  return new RegExp(pattern, 'i').test(name);
}

// Names wheels by position in the Rushdun frame (x right, forward -z).
// Wheels are grouped into axles by z. The front axle is "f", the rear "r",
// axles between them "m1", "m2", ...; left is "l" (x < 0), right is "r".
// Extra wheels on one side of an axle (twin tyres) get 2, 3, ... from the
// outside in. Input: [{ key, centre: [x, y, z] }]. Output: Map key -> name.
export function nameWheels(wheels, tolerance) {
  const out = new Map();
  if (!wheels.length) return out;
  const sorted = [...wheels].sort((a, b) => a.centre[2] - b.centre[2]);
  const span = sorted[sorted.length - 1].centre[2] - sorted[0].centre[2];
  const tol = tolerance ?? Math.max(0.2, span * 0.08);
  const axles = [];
  for (const w of sorted) {
    const last = axles[axles.length - 1];
    if (last && Math.abs(w.centre[2] - last.z) <= tol) {
      last.wheels.push(w);
      last.z = last.wheels.reduce((s, v) => s + v.centre[2], 0) / last.wheels.length;
    } else axles.push({ z: w.centre[2], wheels: [w] });
  }
  axles.forEach((axle, i) => {
    const tag = i === 0 ? 'f' : i === axles.length - 1 ? 'r' : `m${i}`;
    for (const side of ['l', 'r']) {
      const list = axle.wheels
        .filter((w) => (side === 'l' ? w.centre[0] < 0 : w.centre[0] >= 0))
        .sort((a, b) => Math.abs(b.centre[0]) - Math.abs(a.centre[0]));
      list.forEach((w, j) => out.set(w.key, `wheel_${tag}${side}${j ? j + 1 : ''}`));
    }
  });
  return out;
}

const r3 = (v) => Math.round(v * 1000) / 1000;

// Wheelbase (front to rear axle), track per axle and wheel radius, from
// named wheels: [{ name, centre, radius }].
export function axleGeometry(wheels) {
  const by = Object.fromEntries(wheels.map((w) => [w.name, w]));
  const pair = (a, b) => (by[a] && by[b] ? r3(Math.abs(by[b].centre[0] - by[a].centre[0])) : undefined);
  const zOf = (tag) => {
    const ws = wheels.filter((w) => new RegExp(`^wheel_${tag}[lr]\\d*$`).test(w.name));
    return ws.length ? ws.reduce((s, w) => s + w.centre[2], 0) / ws.length : undefined;
  };
  const zf = zOf('f');
  const zr = zOf('r');
  const out = {};
  if (zf !== undefined && zr !== undefined && zr !== zf) out.wheelbase = r3(zr - zf);
  const tf = pair('wheel_fl', 'wheel_fr');
  const tr = pair('wheel_rl', 'wheel_rr');
  if (tf !== undefined) out.trackFront = tf;
  if (tr !== undefined) out.trackRear = tr;
  const radii = wheels.map((w) => w.radius).filter((r) => r > 0);
  if (radii.length) out.wheelRadius = r3(radii.reduce((s, r) => s + r, 0) / radii.length);
  return out;
}

export function attribution(name, blueprint) {
  return `${name} model from CARLA Simulator (carla.org, CARLA blueprint ${blueprint}), licensed CC-BY; converted and reduced by ${AUTHOR}.`;
}

// The credit line for a model from a third-party author.
export function creditLine({ name, author, license, sourcePage }) {
  if (LICENSES[license]?.publicDomain) return `${name} by ${author} (${sourcePage}), ${license}; no credit required. Converted and reduced by ${AUTHOR}.`;
  if (!LICENSES[license]?.credit) return `${name} by ${author} (${sourcePage}), ${license}; no credit required. Converted and reduced by ${AUTHOR}.`;
  return `${name} by ${author} (${sourcePage}), licensed ${license} (${LICENSES[license].url}); converted and reduced by ${AUTHOR}.`;
}

// The <id>.json sidecar written next to the levels of detail. Without a
// licence object the source is a CARLA blueprint (CC-BY, see LICENSE).
// licence: { id, url, author, sourcePage, attribution, checked }.
export function buildSidecar({ id, name, kind, blueprint, source, license, bounds, wheels = [], lods, paint = null, vehicle = null }) {
  validateId(id);
  if (vehicle) {
    const vp = vehicleMetaProblems(vehicle);
    if (vp.length) throw new Error(`vehicle metadata: ${vp.join('; ')}`);
    if (license) throw new Error('pass the licence in the vehicle metadata, not with --license');
    if (!kind) throw new Error('a real vehicle model needs --kind');
  }
  const preset = PRESETS[id] || {};
  const label = name || preset.name || (vehicle ? `${vehicle.make} ${vehicle.model} (${vehicle.modelYear})` : undefined);
  const bp = blueprint || preset.blueprint;
  if (!label) throw new Error(`no display name for "${id}"; pass --name`);
  if (!bp && !source && !license?.sourcePage && !vehicle) throw new Error(`no source for "${id}"; pass --blueprint or --source`);
  if (kind !== undefined && !KINDS[kind]) throw new Error(`kind "${kind}" is not one of ${Object.keys(KINDS).join(', ')}`);
  if (license) {
    const lp = licenseProblem(license.id);
    if (lp) throw new Error(lp);
    for (const k of ['author', 'sourcePage', 'checked']) if (!license[k]) throw new Error(`licence ${k} is missing for "${id}"`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(license.checked)) throw new Error('licence checked date must be YYYY-MM-DD');
  }
  const [min, max] = bounds;
  const dims = {
    length: r3(max[2] - min[2]),
    width: r3(max[0] - min[0]),
    height: r3(max[1] - min[1]),
    ...axleGeometry(wheels),
  };
  const lic = vehicle
    ? {
      license: vehicle.license,
      licenseUrl: vehicle.licenseUrl,
      author: vehicle.author,
      ...(vehicle.sourcePage ? { sourcePage: vehicle.sourcePage } : {}),
      creditRequired: REAL_LICENSES[vehicle.license].credit,
      attribution: `${label} model by ${vehicle.author}, licensed ${vehicle.license} (${vehicle.licenseUrl}).`,
      contributor: vehicle.contributor,
      provenance: vehicle.provenance,
      markings: vehicle.markings,
      vehicle: {
        make: vehicle.make,
        model: vehicle.model,
        modelYear: vehicle.modelYear,
        bodyType: vehicle.bodyType,
        dimensions: vehicle.dimensions,
        mass: vehicle.mass ?? null,
      },
    }
    : license
    ? {
      license: license.id,
      licenseUrl: license.url || LICENSES[license.id].url,
      author: license.author,
      sourcePage: license.sourcePage,
      licenseChecked: license.checked,
      ...(license.note ? { licenseNote: license.note } : {}),
      creditRequired: LICENSES[license.id].credit,
      attribution: license.attribution || creditLine({ name: label, author: license.author, license: license.id, sourcePage: license.sourcePage }),
    }
    : {
      license: LICENSE.id,
      licenseNote: LICENSE.note,
      licenseStatement: LICENSE.statement,
      attribution: attribution(label, bp || 'unknown'),
    };
  return {
    format: 'drive-vehicle-model',
    version: 1,
    id,
    name: label,
    ...(kind ? { kind, class: KINDS[kind].class } : {}),
    source: source || license?.sourcePage || vehicle?.sourcePage || (vehicle ? `Own work by ${vehicle.author}` : `CARLA ${bp}, exported by the author`),
    ...lic,
    ...(paint ? { paint } : {}),
    frame: 'metres; origin on the ground under the middle of the axles; x right, y up, forward is -z',
    dimensions: dims,
    wheels: wheels.map((w) => ({ node: w.name, centre: w.centre.map(r3), radius: r3(w.radius) })),
    lods: lods.map((l) => ({
      lod: l.lod,
      file: l.file,
      triangles: l.triangles,
      budget: l.budget,
      bytes: l.bytes,
      sha256: l.sha256,
      textureSize: l.texture,
      compression: l.compression,
      simplification: l.method,
    })),
  };
}

export function lodFile(outDir, id, lod) {
  return join(outDir, id, `${id}.lod${lod}.glb`);
}

export function formatTable(lods) {
  const rows = [['LOD', 'triangles', 'budget', 'KB', 'textures'], ...lods.map((l) => [
    `LOD${l.lod}`, String(l.triangles), String(l.budget), (l.bytes / 1024).toFixed(1), l.texture ? `${l.texture}px` : 'none',
  ])];
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)));
  return rows.map((r, i) => {
    const line = r.map((cell, c) => (c === 0 ? cell.padEnd(widths[c]) : cell.padStart(widths[c]))).join('  ');
    return i === 0 ? `${line}\n${widths.map((w) => '-'.repeat(w)).join('  ')}` : line;
  }).join('\n');
}

// Where Blender may be. BLENDER wins, then PATH, then the usual install folders.
export function blenderCandidates({ env = {}, platform = 'linux', pathDirs = [], home = '' } = {}) {
  const list = [];
  if (env.BLENDER) list.push(env.BLENDER);
  const exe = platform === 'win32' ? 'blender.exe' : 'blender';
  for (const d of pathDirs) if (d) list.push(join(d, exe));
  if (platform === 'darwin') {
    list.push('/Applications/Blender.app/Contents/MacOS/Blender');
    if (home) list.push(join(home, 'Applications/Blender.app/Contents/MacOS/Blender'));
  } else if (platform === 'win32') {
    const pf = [env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)']].filter(Boolean);
    for (const base of pf) {
      for (const v of ['5.0', '4.5', '4.4', '4.3', '4.2', '4.1', '4.0', '3.6']) {
        list.push(`${base}\\Blender Foundation\\Blender ${v}\\blender.exe`);
      }
      list.push(`${base}\\Blender Foundation\\Blender\\blender.exe`);
    }
    if (env.LOCALAPPDATA) list.push(`${env.LOCALAPPDATA}\\Programs\\Blender Foundation\\Blender\\blender.exe`);
  } else {
    list.push('/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender', '/opt/blender/blender');
  }
  return [...new Set(list)];
}

export const NO_BLENDER = [
  'Blender was not found.',
  'Install Blender (tested with 5.0) from https://www.blender.org/download/ and either put it on PATH',
  'or set BLENDER to the executable, for example:',
  '  BLENDER=/Applications/Blender.app/Contents/MacOS/Blender tools/fbx-to-glb/convert.sh <id> <file.fbx>',
  'A Python with the bpy module also works: set BLENDER_PYTHON to that python.',
].join('\n');

const WHEEL_NAME = /^wheel_(f|r|m\d+)(l|r)\d*$/;

// The real-vehicle fields of a sidecar: metadata, licence, measured size
// against stated size, paint and wheels.
export function realSidecarProblems(sidecar, opts) {
  const v = sidecar.vehicle || {};
  const meta = {
    ...v,
    license: sidecar.license,
    licenseUrl: sidecar.licenseUrl,
    author: sidecar.author,
    sourcePage: sidecar.sourcePage,
    contributor: sidecar.contributor,
    provenance: sidecar.provenance,
    markings: sidecar.markings,
  };
  if (meta.sourcePage === undefined) delete meta.sourcePage;
  const p = vehicleMetaProblems(meta, opts);
  if (!sidecar.kind) p.push('a real vehicle model needs a kind');
  else if (KINDS[sidecar.kind]?.class !== 'vehicle' || sidecar.kind === 'cyclist') p.push(`kind ${sidecar.kind} is not a vehicle kind`);
  if (!sidecar.paint) p.push('no paint material');
  const n = (sidecar.wheels || []).length;
  if (n < (sidecar.kind === 'motorcycle' ? 2 : 4)) p.push(`${n} wheels found; a ${sidecar.kind || 'vehicle'} needs at least ${sidecar.kind === 'motorcycle' ? 2 : 4}`);
  if (sidecar.id && v.make && v.model && v.modelYear && sidecar.id !== realModelId(v.make, v.model, v.modelYear)) {
    p.push(`model id ${sidecar.id} is not ${realModelId(v.make, v.model, v.modelYear)} (<make>-<model>-<year>)`);
  }
  p.push(...scaleProblems(v.dimensions, sidecar.dimensions));
  return p;
}

// Checks one converted model. Input: the sidecar and, per level, what was
// read back from its file: { file, bytes, sha256, triangles, names, extensions,
// bounds: [min, max], textureSizes: [[w, h]], wheelNodes: [names], nodes: [names] }.
// Returns a list of problems; empty means the model passes.
export function checkModel(sidecar, lods, { deny = DEFAULTS.deny, groundTolerance = 0.01 } = {}) {
  const p = [];
  if (sidecar.format !== 'drive-vehicle-model' || sidecar.version !== 1) p.push('sidecar format is not drive-vehicle-model version 1');
  for (const k of ['id', 'name', 'source', 'license', 'attribution']) if (!sidecar[k]) p.push(`sidecar has no ${k}`);
  const real = Boolean(sidecar.vehicle);
  if (real) {
    p.push(...realSidecarProblems(sidecar));
  } else {
    const lp = sidecar.license ? licenseProblem(sidecar.license) : null;
    if (lp) p.push(`licence: ${lp}`);
    if (sidecar.license && sidecar.license !== 'CC-BY') {
      for (const k of ['author', 'sourcePage', 'licenseUrl', 'licenseChecked']) if (!sidecar[k]) p.push(`sidecar has no ${k}`);
    }
    const dn = deniedNames([sidecar.name], deny);
    if (dn.length) p.push(`display name matches the name filter: ${dn.join(', ')}`);
  }
  if (sidecar.kind !== undefined && !KINDS[sidecar.kind]) p.push(`kind ${sidecar.kind} is not known`);
  const d = sidecar.dimensions || {};
  if (isPersonKind(sidecar.kind)) {
    if (!(d.height >= 0.8 && d.height <= 2.2)) p.push(`height ${d.height} m is outside 0.8..2.2 m for a person (units?)`);
    if (!(d.length > 0.1 && d.length <= 1.5)) p.push(`length ${d.length} m is outside 0.1..1.5 m for a person (units?)`);
  } else if (isAircraftKind(sidecar.kind)) {
    // a wing span may be wider than the aircraft is long
    if (!(d.length >= 0.1 && d.length <= 80)) p.push(`length ${d.length} m is outside 0.1..80 m for an aircraft (units?)`);
    if (!(d.height >= 0.05 && d.height <= 25)) p.push(`height ${d.height} m is outside 0.05..25 m for an aircraft (units?)`);
    if (!(d.width >= 0.1 && d.width <= 90)) p.push(`width ${d.width} m is outside 0.1..90 m for an aircraft (units?)`);
  } else {
    if (!(d.length >= 1 && d.length <= 30)) p.push(`length ${d.length} m is outside 1..30 m (units?)`);
    if (!(d.height >= 0.5 && d.height <= 8)) p.push(`height ${d.height} m is outside 0.5..8 m (units?)`);
    if (d.width > d.length) p.push(`width ${d.width} m is above length ${d.length} m (forward axis?)`);
  }
  const wheelNames = (sidecar.wheels || []).map((w) => w.node);
  for (const n of wheelNames) if (!WHEEL_NAME.test(n)) p.push(`wheel name ${n} does not follow wheel_<axle><side>`);
  if (wheelNames.length && sidecar.wheels.length >= 4) {
    const zs = sidecar.wheels.map((w) => w.centre[2]);
    const xs = sidecar.wheels.map((w) => w.centre[0]);
    const mid = (Math.min(...zs) + Math.max(...zs)) / 2;
    if (Math.abs(mid) > 0.02) p.push(`axle midpoint is ${mid.toFixed(3)} m from the origin along z`);
    if (Math.abs((Math.min(...xs) + Math.max(...xs)) / 2) > 0.02) p.push('wheels are not centred on x = 0');
    const front = sidecar.wheels.filter((w) => /^wheel_f/.test(w.node));
    const rear = sidecar.wheels.filter((w) => /^wheel_r[lr]/.test(w.node));
    if (front.length && rear.length && !(front[0].centre[2] < rear[0].centre[2])) p.push('front wheels are not at -z');
    for (const w of sidecar.wheels) if ((w.node.endsWith('l') || /l\d+$/.test(w.node)) !== (w.centre[0] < 0)) p.push(`${w.node} is on the wrong side`);
  }
  const listed = sidecar.lods || [];
  if (listed.length !== lods.length) p.push(`sidecar lists ${listed.length} levels, found ${lods.length}`);
  lods.forEach((l, i) => {
    const s = listed[i] || {};
    const tag = `LOD${i}`;
    if (s.file !== l.file) p.push(`${tag}: sidecar file ${s.file} is not ${l.file}`);
    if (s.sha256 !== l.sha256) p.push(`${tag}: sha256 differs from the sidecar`);
    if (s.bytes !== l.bytes) p.push(`${tag}: size ${l.bytes} differs from the sidecar ${s.bytes}`);
    if (s.triangles !== l.triangles) p.push(`${tag}: ${l.triangles} triangles, sidecar says ${s.triangles}`);
    if (l.triangles > s.budget) p.push(`${tag}: ${l.triangles} triangles is over the ${s.budget} budget`);
    if (i > 0 && l.triangles > lods[i - 1].triangles) p.push(`${tag}: more triangles than LOD${i - 1}`);
    if (s.compression && !(l.extensions || []).includes(s.compression)) p.push(`${tag}: ${s.compression} is not used`);
    if (!s.compression) p.push(`${tag}: no mesh compression`);
    const bad = deniedNames(l.names || [], deny);
    if (bad.length) p.push(`${tag}: names match the name filter: ${bad.join(', ')}`);
    const hulls = (l.names || []).filter((n) => /^collision_/.test(n));
    if (hulls.length) p.push(`${tag}: collision hulls belong in the source file only: ${[...new Set(hulls)].join(', ')}`);
    if (real) {
      const k = KINDS[sidecar.kind];
      if (k && s.budget > k.budgets[i]) p.push(`${tag}: budget ${s.budget} is above the ${sidecar.kind} budget ${k.budgets[i]}`);
      if (k && s.textureSize > k.textures[i]) p.push(`${tag}: texture size ${s.textureSize} is above the ${sidecar.kind} size ${k.textures[i]}`);
      if (l.bytes > REAL_LIMITS.lodBytes) p.push(`${tag}: ${l.bytes} bytes, over ${REAL_LIMITS.lodBytes}`);
      for (const n of new Set(l.nodes || [])) { const np = partNameProblem(n); if (np && n !== sidecar.id) p.push(`${tag}: ${np}`); }
    }
    for (const n of wheelNames) if (!(l.wheelNodes || []).includes(n)) p.push(`${tag}: wheel node ${n} is missing`);
    if (l.bounds) {
      const minY = l.bounds[0][1];
      if (Math.abs(minY) > groundTolerance) p.push(`${tag}: lowest point is ${minY.toFixed(3)} m, not on the ground`);
    }
    for (const [w, h] of l.textureSizes || []) if (w > s.textureSize || h > s.textureSize) p.push(`${tag}: texture ${w}x${h} is above ${s.textureSize}`);
  });
  return p;
}

// The manifest apps load: vehicles/models/index.json (and aircraft/models/index.json,
// in the same format), one entry per model with its kind, class, level files,
// their sizes and sha256, size, wheels, paint and credit, and the pinned source
// file where build-models.mjs recorded one.
export function buildManifest(sidecars) {
  const models = [...sidecars].sort((a, b) => a.id.localeCompare(b.id)).map((s) => {
    if (!s.kind) throw new Error(`${s.id}: the sidecar has no kind`);
    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      class: s.class || KINDS[s.kind].class,
      files: s.lods.map((l) => `${s.id}/${l.file}`),
      triangles: s.lods.map((l) => l.triangles),
      bytes: s.lods.map((l) => l.bytes),
      sha256: s.lods.map((l) => l.sha256),
      sidecar: `${s.id}/${s.id}.json`,
      dimensions: s.dimensions,
      wheels: s.wheels.map((w) => ({ node: w.node, radius: w.radius })),
      ...(s.paint ? { paint: s.paint } : {}),
      license: s.license,
      ...(s.licenseNote && s.license !== LICENSE.id ? { licenseNote: s.licenseNote } : {}),
      author: s.author || null,
      sourcePage: s.sourcePage || null,
      creditRequired: s.creditRequired !== false,
      attribution: s.attribution,
      ...(s.sourceFile ? { sourceFile: s.sourceFile } : {}),
      ...(s.vehicle ? { vehicle: { make: s.vehicle.make, model: s.vehicle.model, modelYear: s.vehicle.modelYear, bodyType: s.vehicle.bodyType } } : {}),
    };
  });
  return { format: 'drive-vehicle-models', version: 1, models };
}
