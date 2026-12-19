// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
// A made-up real vehicle model for the tests: metadata, wheels and sidecar.
import { buildSidecar } from '../../tools/fbx-to-glb/lib.mjs';

export const META = Object.freeze({
  make: 'Testmake',
  model: 'Testcar',
  modelYear: 2024,
  bodyType: 'hatchback',
  dimensions: { length: 4.2, width: 1.8, height: 1.45, wheelbase: 2.6, trackFront: 1.54, trackRear: 1.54 },
  mass: 1250,
  license: 'AGPL-3.0-or-later',
  licenseUrl: 'https://www.gnu.org/licenses/agpl-3.0.html',
  author: 'A. Contributor',
  contributor: 'A. Contributor <a@example.org>',
  provenance: 'Modelled from my own photographs and the published dimensions; no third-party model, scan or texture was used.',
  markings: { removed: true },
});
export const meta = (over = {}) => ({ ...structuredClone(META), ...over });

export const WHEELS = [['wheel_fl', -0.77, -1.3], ['wheel_fr', 0.77, -1.3], ['wheel_rl', -0.77, 1.3], ['wheel_rr', 0.77, 1.3]]
  .map(([name, x, z]) => ({ name, centre: [x, 0.32, z], radius: 0.32 }));
export const lodsFor = (budgets = [8000, 3000, 1500], textures = [512, 256, 128]) => [0, 1, 2].map((lod) => ({
  lod, budget: budgets[lod], texture: textures[lod], file: `testmake-testcar-2024.lod${lod}.glb`, triangles: 1000 - lod * 100,
  bytes: 20000, sha256: 'ab'.repeat(32), compression: 'EXT_meshopt_compression', method: 'none',
}));
export function realSidecar(over = {}) {
  return buildSidecar({
    id: 'testmake-testcar-2024', kind: 'sedan', bounds: [[-0.92, 0, -2.11], [0.92, 1.45, 2.11]], wheels: WHEELS, lods: lodsFor(),
    paint: { material: 'paint', colour: [0.2, 0.3, 0.5], shade: false }, vehicle: meta(over),
  });
}
