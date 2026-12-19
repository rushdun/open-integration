// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Generates the generic vehicle models in vehicles/*.json from a few
// proportions per class. Shapes are simple primitives (box, tapered box,
// wheel) so any renderer can rebuild them. Run: node tools/build-vehicles.mjs

import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const DIMS = {
  sedan: { l: 4.6, w: 1.85, h: 1.45, wb: 2.75, class: 'car', label: 'Sedan' },
  suv: { l: 4.8, w: 1.95, h: 1.75, wb: 2.85, class: 'car', label: 'SUV' },
  pickup: { l: 5.4, w: 2.0, h: 1.85, wb: 3.3, class: 'car', label: 'Pickup' },
  van: { l: 5.2, w: 2.0, h: 2.3, wb: 3.2, class: 'van', label: 'Van' },
  truck: { l: 9.5, w: 2.5, h: 3.6, wb: 5.6, class: 'truck', label: 'Box truck' },
};

const r3 = (v) => Math.round(v * 1000) / 1000;
const box = (w, h, d, x = 0, y = 0, z = 0) => ({ box: [w, h, d].map(r3), at: [x, y, z].map(r3) });
const taper = (w, h, d, front, rear, top, x = 0, y = 0, z = 0) => ({ taper: [w, h, d, front, rear, top].map(r3), at: [x, y, z].map(r3) });
const wheel = (r, width, x, z) => ({ wheel: [r, width].map(r3), at: [x, r, z].map(r3) });

function wheels(V, r, width, axles) {
  const out = [];
  for (const z of axles) for (const sx of [-1, 1]) out.push(wheel(r, width, sx * (V.w / 2 - width / 2 - 0.02), z));
  return out;
}

function lamps(V, y, zF, zR) {
  const f = [], r = [];
  for (const sx of [-1, 1]) { f.push(box(0.36, 0.12, 0.05, sx * (V.w / 2 - 0.32), y, zF)); r.push(box(0.36, 0.12, 0.05, sx * (V.w / 2 - 0.32), y, zR)); }
  return [{ material: 'headlamp', shapes: f }, { material: 'taillamp', shapes: r }];
}

export function model(id) {
  const V = DIMS[id];
  const { l, w, h } = V;
  const parts = [];
  if (id === 'truck') {
    const cabL = 2.3, zc = -l / 2 + cabL / 2, boxL = l - cabL - 0.25;
    parts.push({ material: 'paint', tint: true, shapes: [box(w, 1.55, cabL, 0, 0.55, zc), taper(w, 0.75, cabL * 0.92, 0.12, 0, 0.94, 0, 2.1, zc + 0.08)] });
    parts.push({ material: 'glass', shapes: [box(w * 1.004, 0.55, 0.06, 0, 2.15, -l / 2 + 0.08)] });
    parts.push({ material: 'cargo', shapes: [box(w, 3.0, boxL, 0, 0.62, zc + cabL / 2 + boxL / 2 + 0.25), box(w * 0.7, 0.3, l, 0, 0.35, 0)] });
    parts.push({ material: 'tire', shapes: wheels(V, 0.5, 0.36, [-l / 2 + 1.1, l / 2 - 2.2, l / 2 - 1.1]) });
    parts.push(...lamps(V, 0.85, -l / 2 - 0.01, l / 2 + 0.01));
  } else {
    const r = id === 'sedan' ? 0.33 : 0.37;
    const clear = r * 0.85;
    const bodyH = { sedan: 0.62, suv: 0.82, pickup: 0.78, van: 1.05 }[id];
    const top = clear + bodyH;
    const axles = [-V.wb / 2 - 0.05, V.wb / 2 - 0.05];
    if (id === 'van') {
      parts.push({ material: 'paint', tint: true, shapes: [box(w, bodyH, l, 0, clear, 0), taper(w, h - top, l * 0.98, 0.1, 0, 0.97, 0, top, 0.02)] });
      parts.push({ material: 'glass', shapes: [taper(w * 1.01, 0.5, l * 0.985, 0.08, 0, 0.98, 0, top + 0.12, 0.02)] });
    } else if (id === 'pickup') {
      const cabL = l * 0.38, zc = -l * 0.12;
      parts.push({ material: 'paint', tint: true, shapes: [box(w, bodyH, l, 0, clear, 0), box(0.1, 0.42, l * 0.42, -w / 2 + 0.05, top, l * 0.27), box(0.1, 0.42, l * 0.42, w / 2 - 0.05, top, l * 0.27), box(w, 0.42, 0.1, 0, top, l / 2 - 0.05), box(w * 0.86, 0.07, cabL * 0.62, 0, h - 0.07, zc + 0.04)] });
      parts.push({ material: 'glass', shapes: [taper(w * 0.9, h - top - 0.07, cabL, 0.18, 0.04, 0.94, 0, top, zc)] });
    } else {
      const cabL = id === 'suv' ? l * 0.6 : l * 0.5;
      const zc = id === 'suv' ? l * 0.06 : l * 0.04;
      const tf = id === 'suv' ? 0.12 : 0.2, tr = id === 'suv' ? 0.03 : 0.16;
      parts.push({ material: 'paint', tint: true, shapes: [box(w, bodyH, l, 0, clear, 0), box(w * 0.84, 0.06, cabL * (1 - tf - tr), 0, h - 0.06, zc + ((tf - tr) * cabL) / 2)] });
      parts.push({ material: 'glass', shapes: [taper(w * 0.88, h - top - 0.06, cabL, tf, tr, 0.9, 0, top, zc)] });
    }
    parts.push({ material: 'trim', shapes: [box(w + 0.02, 0.16, 0.12, 0, clear + 0.02, -l / 2 + 0.05), box(w + 0.02, 0.16, 0.12, 0, clear + 0.02, l / 2 - 0.05)] });
    parts.push({ material: 'tire', shapes: wheels(V, r, 0.24, axles) });
    parts.push(...lamps(V, top - 0.2, -l / 2 - 0.01, l / 2 + 0.01));
  }
  return {
    format: 'drive-vehicle', version: 1, id, label: V.label, class: V.class,
    license: 'AGPL-3.0-or-later', copyright: 'Copyright (C) 2026 Abdul, Hashim',
    frame: 'metres; origin on the ground at the body centre; x right, y up, forward is -z',
    dimensions: { length: V.l, width: V.w, height: V.h, wheelbase: V.wb },
    parts,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'vehicles');
  mkdirSync(dir, { recursive: true });
  const index = [];
  for (const id of Object.keys(DIMS)) {
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(model(id), null, 1) + '\n');
    index.push({ id, label: DIMS[id].label, class: DIMS[id].class, file: `${id}.json` });
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ format: 'drive-vehicle-index', version: 1, license: 'AGPL-3.0-or-later', copyright: 'Copyright (C) 2026 Abdul, Hashim', vehicles: index }, null, 1) + '\n');
  console.log(`wrote ${index.length} models`);
}
