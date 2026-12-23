// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Generates the generic aircraft in aircraft/*.json: a quadcopter drone, a
// light high-wing plane, a light helicopter and a narrow-body twin-jet
// airliner. They use the drive-vehicle format of vehicles/*.json (boxes,
// tapered boxes and wheels) plus one more shape, the disc, for rotors and
// propellers; parts marked "spin" can be turned by a renderer.
// Run: node tools/build-aircraft.mjs

import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Proportions per aircraft: span (width), length and rotor diameter in
// metres, class and label; the rest of each shape follows from them.
export const DIMS = {
  drone: { span: 0.5, length: 0.44, class: 'drone', label: 'Drone' },
  plane: { span: 11, length: 8, class: 'plane', label: 'Light plane' },
  heli: { rotor: 10, class: 'heli', label: 'Helicopter' },
  airliner: { span: 36, length: 38, class: 'airliner', label: 'Airliner' },
};

export const SPIN = Object.freeze(['rotor', 'prop']);

const r3 = (v) => Math.round(v * 1000) / 1000;
const box = (w, h, d, x = 0, y = 0, z = 0) => ({ box: [w, h, d].map(r3), at: [x, y, z].map(r3) });
const taper = (w, h, d, front, rear, top, x = 0, y = 0, z = 0) => ({ taper: [w, h, d, front, rear, top].map(r3), at: [x, y, z].map(r3) });
const wheel = (r, width, x, z) => ({ wheel: [r, width].map(r3), at: [x, r, z].map(r3) });
// A disc of radius r and thickness t centred at (x, y, z); its axis is y
// (a rotor), z (a propeller facing forward) or x (a tail rotor).
const disc = (r, t, x, y, z, axis = 'y') => ({ disc: [r, t].map(r3), at: [x, y, z].map(r3), ...(axis === 'y' ? {} : { axis }) });
// Both sides of the centre line.
const pair = (f) => [f(-1), f(1)];

/** The extent of one shape: [[minX, minY, minZ], [maxX, maxY, maxZ]]. */
export function shapeBounds(s) {
  const [x, y, z] = s.at;
  if (s.box || s.taper) {
    const [w, h, d] = s.box || s.taper;
    return [[x - w / 2, y, z - d / 2], [x + w / 2, y + h, z + d / 2]];
  }
  if (s.wheel) {
    const [r, w] = s.wheel;
    return [[x - w / 2, y - r, z - r], [x + w / 2, y + r, z + r]];
  }
  if (s.disc) {
    const [r, t] = s.disc;
    const half = { x: [t / 2, r, r], y: [r, t / 2, r], z: [r, r, t / 2] }[s.axis || 'y'];
    return [[x - half[0], y - half[1], z - half[2]], [x + half[0], y + half[1], z + half[2]]];
  }
  throw new Error(`unknown shape ${JSON.stringify(s)}`);
}

/** The extent of all parts. */
export function partsBounds(parts) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (const s of p.shapes) {
    const [a, b] = shapeBounds(s);
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], a[i]); max[i] = Math.max(max[i], b[i]); }
  }
  return [min, max];
}

function drone() {
  const { span, length } = DIMS.drone;
  const r = 0.09; // rotor radius
  const mx = span / 2 - r; // motor offset across
  const mz = length / 2 - r; // motor offset fore and aft
  const legH = 0.05;
  const bodyY = legH;
  const armY = bodyY + 0.03;
  const motorY = armY + 0.015;
  return [
    { material: 'paint', tint: true, shapes: [box(0.11, 0.05, 0.17, 0, bodyY, 0), taper(0.09, 0.025, 0.12, 0.3, 0.3, 0.8, 0, bodyY + 0.05, 0)] },
    { material: 'trim', shapes: [
      box(mx * 2, 0.012, 0.024, 0, armY, -mz), box(mx * 2, 0.012, 0.024, 0, armY, mz),
      ...[-mz, mz].flatMap((z) => pair((sx) => box(0.028, 0.03, 0.028, sx * mx, motorY - 0.015, z))),
      ...pair((sx) => box(0.012, legH, 0.012, sx * 0.04, 0, -0.06)), ...pair((sx) => box(0.012, legH, 0.012, sx * 0.04, 0, 0.06)),
      ...pair((sx) => box(0.012, 0.008, 0.16, sx * 0.04, 0, 0)),
    ] },
    { material: 'glass', shapes: [box(0.035, 0.035, 0.03, 0, bodyY - 0.004, -0.098)] },
    { material: 'trim', spin: 'rotor', shapes: [-mz, mz].flatMap((z) => pair((sx) => disc(r, 0.005, sx * mx, motorY + 0.02, z))) },
    { material: 'headlamp', shapes: pair((sx) => box(0.012, 0.008, 0.012, sx * mx, armY - 0.008, -mz)) },
    { material: 'taillamp', shapes: pair((sx) => box(0.012, 0.008, 0.012, sx * mx, armY - 0.008, mz)) },
  ];
}

function plane() {
  const { span, length } = DIMS.plane;
  const z0 = -length / 2; // nose (propeller) at z0, tail at +length/2
  const belly = 0.75;
  const cabW = 1.15;
  const propR = 0.95;
  const noseL = 1.7; const cabL = 2.4; const tailL = length - 0.1 - noseL - cabL;
  const zNose = z0 + 0.1 + noseL / 2;
  const zCab = z0 + 0.1 + noseL + cabL / 2;
  const zTail = z0 + 0.1 + noseL + cabL + tailL / 2;
  const cabTop = belly + 1.4;
  const wingY = cabTop;
  const finH = 1.25;
  return [
    { material: 'paint', tint: true, shapes: [
      taper(1.05, 1.15, noseL, 0.35, 0, 0.85, 0, belly + 0.05, zNose),
      box(cabW, 1.4, cabL, 0, belly, zCab),
      taper(cabW * 0.95, 1.2, tailL, 0, 0.75, 0.45, 0, belly + 0.25, zTail),
      box(span, 0.18, 1.5, 0, wingY, zCab - 0.2),
      box(3.4, 0.1, 0.95, 0, belly + 0.75, length / 2 - 0.5),
      taper(0.1, finH, 1.25, 0.55, 0, 1, 0, belly + 0.8, length / 2 - 0.65),
    ] },
    { material: 'glass', shapes: [
      taper(cabW * 0.92, 0.55, 1.0, 0.7, 0, 0.9, 0, cabTop - 0.56, zCab - cabL / 2 + 0.25),
      box(cabW + 0.02, 0.45, 1.6, 0, belly + 0.8, zCab + 0.15),
    ] },
    { material: 'trim', shapes: [
      taper(0.36, 0.36, 0.3, 0.5, 0, 0.5, 0, belly + 0.5 - 0.18, z0 + 0.1 + 0.15),
      box(0.07, belly - 0.35, 0.07, 0, 0.35, z0 + 1.0),
      box(2.4, 0.06, 0.12, 0, 0.42, zCab + 0.6),
    ] },
    { material: 'trim', spin: 'prop', shapes: [disc(propR, 0.05, 0, belly + 0.5, z0 + 0.025, 'z')] },
    { material: 'tire', shapes: [wheel(0.19, 0.12, 0, z0 + 1.0), ...pair((sx) => wheel(0.25, 0.15, sx * 1.2, zCab + 0.6))] },
    { material: 'headlamp', shapes: [box(0.2, 0.08, 0.04, -span / 2 + 2.2, wingY + 0.05, zCab - 0.97)] },
    { material: 'taillamp', shapes: [box(0.12, 0.06, 0.12, 0, belly + 0.8 + finH, length / 2 - 0.42)] },
  ];
}

function heli() {
  const { rotor } = DIMS.heli;
  const R = rotor / 2;
  const skidH = 0.08; const cabY = 0.55; const cabH = 1.6; const cabTop = cabY + cabH;
  const zMast = -1.0;
  const cabL = 3.0; const zCab = zMast + 0.3;
  const boomL = 4.9; const zBoom = zCab + cabL / 2 - 0.4 + boomL / 2;
  const zTail = zBoom + boomL / 2;
  const tailR = 0.72;
  return [
    { material: 'paint', tint: true, shapes: [
      box(1.5, cabH, cabL, 0, cabY, zCab),
      box(0.95, 0.4, 1.7, 0, cabTop, zCab + 0.55),
      box(0.36, 0.36, boomL, 0, cabY + 0.85, zBoom),
      taper(0.08, 1.05, 0.75, 0.45, 0, 1, 0, cabY + 1.0, zTail - 0.3),
      box(1.7, 0.06, 0.42, 0, cabY + 0.95, zTail - 0.9),
    ] },
    { material: 'glass', shapes: [taper(1.44, 1.15, 1.25, 0.6, 0, 0.82, 0, cabY + 0.35, zCab - cabL / 2 + 0.5)] },
    { material: 'trim', shapes: [
      ...pair((sx) => box(0.08, skidH, 3.3, sx * 0.95, 0, zCab + 0.15)),
      ...[zCab - 0.8, zCab + 0.9].flatMap((z) => [...pair((sx) => box(0.06, cabY - skidH + 0.02, 0.06, sx * 0.95, skidH, z)), box(1.96, 0.06, 0.06, 0, cabY - 0.04, z)]),
      box(0.16, 0.38, 0.16, 0, cabTop + 0.4, zMast),
      box(0.5, 0.12, 0.5, 0, cabTop + 0.74, zMast),
    ] },
    { material: 'trim', spin: 'rotor', shapes: [disc(R, 0.06, 0, cabTop + 0.9, zMast), disc(tailR, 0.05, 0.24, cabY + 1.45, zTail - 0.05, 'x')] },
    { material: 'headlamp', shapes: [box(0.18, 0.08, 0.06, 0, cabY + 0.05, zCab - cabL / 2 + 0.2)] },
    { material: 'taillamp', shapes: [box(0.1, 0.08, 0.1, 0, cabY + 2.05, zTail - 0.15)] },
  ];
}

function airliner() {
  const { span, length } = DIMS.airliner;
  const z0 = -length / 2;
  const belly = 2.4; const fusW = 3.95; const fusH = 4.1; const fusTop = belly + fusH;
  const noseL = 5; const tailL = 10; const midL = length - noseL - tailL;
  const zMid = z0 + noseL + midL / 2;
  const wingY = belly + 0.35;
  const engX = 5.75; const engR = 1.05; const engY = wingY - 0.35 - engR; // centre
  const gearZ = zMid + 4.5;
  return [
    { material: 'paint', tint: true, shapes: [
      taper(fusW, fusH, noseL, 0.55, 0, 0.8, 0, belly, z0 + noseL / 2),
      box(fusW, fusH, midL, 0, belly, zMid),
      taper(fusW * 0.9, fusH * 0.7, tailL, 0, 0.8, 0.4, 0, belly + fusH * 0.3, length / 2 - tailL / 2),
      box(12.5, 0.5, 6.5, 0, wingY, zMid + 2.5),
      ...pair((sx) => box(11.75, 0.3, 3.4, sx * (6.25 + 11.75 / 2), wingY + 0.1, zMid + 4.6)),
      box(12.4, 0.3, 3.2, 0, belly + 3.2, length / 2 - 2.0),
      taper(0.45, 5.9, 6, 0.6, 0, 1, 0, fusTop - 0.2, length / 2 - 3.1),
      ...pair((sx) => taper(2 * engR, 2 * engR, 4.4, 0, 0.25, 0.85, sx * engX, engY - engR, zMid + 0.6)),
    ] },
    { material: 'glass', shapes: [
      taper(fusW * 0.75, 0.7, 2.2, 0.6, 0, 0.8, 0, belly + 2.75, z0 + 1.6),
      box(fusW + 0.03, 0.35, midL - 2, 0, belly + 2.45, zMid),
    ] },
    { material: 'trim', shapes: [
      ...pair((sx) => disc(engR * 0.88, 0.1, sx * engX, engY, zMid + 0.6 - 2.2 - 0.05, 'z')),
      ...pair((sx) => box(0.4, wingY - (engY + engR) + 0.05, 2.5, sx * engX, engY + engR - 0.05, zMid + 1.6)),
      box(0.25, belly - 0.8, 0.25, 0, 0.8, z0 + 5.2),
      ...pair((sx) => box(0.3, wingY - 1.2, 0.3, sx * 3.8, 1.2, gearZ)),
    ] },
    { material: 'tire', shapes: [...pair((sx) => wheel(0.4, 0.25, sx * 0.22, z0 + 5.2)), ...[3.45, 4.15].flatMap((x) => pair((sx) => wheel(0.6, 0.36, sx * x, gearZ)))] },
    { material: 'headlamp', shapes: pair((sx) => box(0.3, 0.15, 0.06, sx * 2.6, wingY + 0.15, zMid + 2.5 - 3.25 - 0.03)) },
    { material: 'taillamp', shapes: [box(0.3, 0.15, 0.3, 0, fusTop, zMid + 1.5), box(0.2, 0.12, 0.3, -span / 2 + 0.1, wingY + 0.4, zMid + 4.6)] },
  ];
}

const BUILDERS = { drone, plane, heli, airliner };

export function model(id) {
  const A = DIMS[id];
  const parts = BUILDERS[id]();
  // put the middle of the overall length at z = 0, as the cars' body centre
  const [min0, max0] = partsBounds(parts);
  const dz = -(min0[2] + max0[2]) / 2;
  for (const p of parts) for (const s of p.shapes) s.at = [s.at[0], s.at[1], r3(s.at[2] + dz)];
  const [min, max] = partsBounds(parts);
  const dimensions = { length: r3(max[2] - min[2]), width: r3(max[0] - min[0]), height: r3(max[1] - min[1]) };
  const wheels = parts.filter((p) => p.material === 'tire').flatMap((p) => p.shapes.map((s) => s.at[2]));
  if (wheels.length) dimensions.wheelbase = r3(Math.max(...wheels) - Math.min(...wheels));
  const rotor = parts.filter((p) => p.spin === 'rotor').flatMap((p) => p.shapes).filter((s) => !s.axis);
  if (id === 'heli') dimensions.rotorDiameter = r3(rotor[0].disc[0] * 2);
  return {
    format: 'drive-vehicle', version: 1, id, label: A.label, class: A.class,
    license: 'AGPL-3.0-or-later', copyright: 'Copyright (c) 2026 Hashim Abdul',
    frame: 'metres; origin on the ground at the body centre; x right, y up, forward is -z',
    dimensions,
    parts,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'aircraft');
  mkdirSync(dir, { recursive: true });
  const index = [];
  for (const id of Object.keys(DIMS)) {
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(model(id), null, 1) + '\n');
    index.push({ id, label: DIMS[id].label, class: DIMS[id].class, file: `${id}.json` });
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ format: 'drive-aircraft-index', version: 1, license: 'AGPL-3.0-or-later', copyright: 'Copyright (c) 2026 Hashim Abdul', aircraft: index }, null, 1) + '\n');
  console.log(`wrote ${index.length} aircraft`);
}
