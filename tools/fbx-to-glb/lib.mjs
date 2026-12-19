// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Pure helpers for the model pipeline (FBX, glTF, GLB or OBJ in; glb levels
// of detail out): options, level-of-detail planning, wheel naming, name
// filters, licences, the sidecar, the manifest and the summary table.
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
export const KINDS = Object.freeze({
  sedan: CAR, suv: CAR, pickup: CAR, van: CAR, police: CAR, taxi: CAR, ambulance: CAR,
  truck: BIG, bus: BIG, firetruck: BIG,
  motorcycle: SMALL, cyclist: SMALL,
  pedestrian: PERSON, child: PERSON,
});
export const isPersonKind = (kind) => kind === 'pedestrian' || kind === 'child';

// Licences a model may carry here: the files are redistributed in a public
// repository and reduced, converted and rendered by other software, so the
// licence must allow redistribution and changes without share-alike terms.
export const LICENSES = Object.freeze({
  'CC0-1.0': { url: 'https://creativecommons.org/publicdomain/zero/1.0/', credit: false },
  'CC-BY-4.0': { url: 'https://creativecommons.org/licenses/by/4.0/', credit: true },
  'CC-BY-3.0': { url: 'https://creativecommons.org/licenses/by/3.0/', credit: true },
  'CC-BY': { url: 'https://github.com/carla-simulator/carla#licenses', credit: true },
});

/** Why a licence id cannot be used here, or null when it can. */
export function licenseProblem(id) {
  if (typeof id !== 'string' || !id) return 'no licence';
  if (/(^|-)(NC|ND|SA)(-|$)/i.test(id)) return `${id} has a non-commercial, no-derivatives or share-alike term`;
  if (!LICENSES[id]) return `${id} is not one of ${Object.keys(LICENSES).join(', ')}`;
  return null;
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

// Names wheels by position in the Drive World frame (x right, forward -z).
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
  if (!LICENSES[license]?.credit) return `${name} by ${author} (${sourcePage}), ${license}; no credit required. Converted and reduced by ${AUTHOR}.`;
  return `${name} by ${author} (${sourcePage}), licensed ${license} (${LICENSES[license].url}); converted and reduced by ${AUTHOR}.`;
}

// The <id>.json sidecar written next to the levels of detail. Without a
// licence object the source is a CARLA blueprint (CC-BY, see LICENSE).
// licence: { id, url, author, sourcePage, attribution, checked }.
export function buildSidecar({ id, name, kind, blueprint, source, license, bounds, wheels = [], lods, paint = null }) {
  validateId(id);
  const preset = PRESETS[id] || {};
  const label = name || preset.name;
  const bp = blueprint || preset.blueprint;
  if (!label) throw new Error(`no display name for "${id}"; pass --name`);
  if (!bp && !source && !license?.sourcePage) throw new Error(`no source for "${id}"; pass --blueprint or --source`);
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
  const lic = license
    ? {
      license: license.id,
      licenseUrl: license.url || LICENSES[license.id].url,
      author: license.author,
      sourcePage: license.sourcePage,
      licenseChecked: license.checked,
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
    source: source || license?.sourcePage || `CARLA ${bp}, exported by the author`,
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

// Checks one converted model. Input: the sidecar and, per level, what was
// read back from its file: { file, bytes, sha256, triangles, names, extensions,
// bounds: [min, max], textureSizes: [[w, h]], wheelNodes: [names] }.
// Returns a list of problems; empty means the model passes.
export function checkModel(sidecar, lods, { deny = DEFAULTS.deny, groundTolerance = 0.01 } = {}) {
  const p = [];
  if (sidecar.format !== 'drive-vehicle-model' || sidecar.version !== 1) p.push('sidecar format is not drive-vehicle-model version 1');
  for (const k of ['id', 'name', 'source', 'license', 'attribution']) if (!sidecar[k]) p.push(`sidecar has no ${k}`);
  const lp = sidecar.license ? licenseProblem(sidecar.license) : null;
  if (lp) p.push(`licence: ${lp}`);
  if (sidecar.license && sidecar.license !== 'CC-BY') {
    for (const k of ['author', 'sourcePage', 'licenseUrl', 'licenseChecked']) if (!sidecar[k]) p.push(`sidecar has no ${k}`);
  }
  if (sidecar.kind !== undefined && !KINDS[sidecar.kind]) p.push(`kind ${sidecar.kind} is not known`);
  const dn = deniedNames([sidecar.name], deny);
  if (dn.length) p.push(`display name matches the name filter: ${dn.join(', ')}`);
  const d = sidecar.dimensions || {};
  if (isPersonKind(sidecar.kind)) {
    if (!(d.height >= 0.8 && d.height <= 2.2)) p.push(`height ${d.height} m is outside 0.8..2.2 m for a person (units?)`);
    if (!(d.length > 0.1 && d.length <= 1.5)) p.push(`length ${d.length} m is outside 0.1..1.5 m for a person (units?)`);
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
    for (const n of wheelNames) if (!(l.wheelNodes || []).includes(n)) p.push(`${tag}: wheel node ${n} is missing`);
    if (l.bounds) {
      const minY = l.bounds[0][1];
      if (Math.abs(minY) > groundTolerance) p.push(`${tag}: lowest point is ${minY.toFixed(3)} m, not on the ground`);
    }
    for (const [w, h] of l.textureSizes || []) if (w > s.textureSize || h > s.textureSize) p.push(`${tag}: texture ${w}x${h} is above ${s.textureSize}`);
  });
  return p;
}

// The manifest apps load: vehicles/models/index.json, one entry per model
// with its kind, class, level files, size, wheels, paint and credit.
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
      sidecar: `${s.id}/${s.id}.json`,
      dimensions: s.dimensions,
      wheels: s.wheels.map((w) => ({ node: w.node, radius: w.radius })),
      ...(s.paint ? { paint: s.paint } : {}),
      license: s.license,
      author: s.author || null,
      sourcePage: s.sourcePage || null,
      creditRequired: s.creditRequired !== false,
      attribution: s.attribution,
    };
  });
  return { format: 'drive-vehicle-models', version: 1, models };
}
