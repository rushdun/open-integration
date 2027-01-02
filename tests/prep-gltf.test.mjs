// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import {
  FORWARD_TURN, PAINT, arrange, clusterWheels, fitScales, joinPrims, multiply, paintByTexture, paintNames, parsePrepArgs, primBounds,
  rotationY, scaling, splitAtX, splitLiftedWheels, transformPrim, translation, unitFactor,
} from '../tools/fbx-to-glb/prep-lib.mjs';
import { mtlLibs, parseMtl, parseObj } from '../tools/fbx-to-glb/obj-lib.mjs';
import { prepStep } from '../tools/fbx-to-glb/convert.mjs';

const root = new URL('..', import.meta.url).pathname;
const tools = join(root, 'tools', 'fbx-to-glb');
const near = (a, b, eps = 1e-4) => Math.abs(a - b) <= eps;

// A box as a prim: 12 triangles, outward winding.
function box([x0, y0, z0], [x1, y1, z1], material = 'm') {
  const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]];
  return { material, attributes: { POSITION: Float32Array.from(P.flat()), NORMAL: Float32Array.from(P.flat().map(() => 0.577)) }, indices: Uint32Array.from(F.flat()) };
}
// A wheel as a box: radius r, width w, centred at c (axle along x).
const wheel = (c, r = 0.3, w = 0.2) => box([c[0] - w / 2, c[1] - r, c[2] - r], [c[0] + w / 2, c[1] + r, c[2] + r], 'tyre');

test('preparation options match the Blender step and refuse what needs Blender', () => {
  // @verifies AST-20
  const { input, output, opts } = parsePrepArgs(['in.glb', 'out.glb', '--forward', '-y', '--fit', '4.6,1.85,1.45', '--paint', 'texture:auto', '--no-join']);
  assert.equal(input, 'in.glb');
  assert.equal(output, 'out.glb');
  assert.deepEqual(opts.fit, [4.6, 1.85, 1.45]);
  assert.equal(opts.join, false);
  assert.equal(opts.paint, 'texture:auto');
  for (const [args, want] of [
    [['in.fbx', 'out.glb'], /\.gltf, \.glb or \.obj/],
    [['in.glb', 'out.glb', '--pose', 'idle'], /needs the Blender step/],
    [['in.glb', 'out.glb', '--forward', 'z'], /--forward/],
    [['in.glb', 'out.glb', '--fit', '4,2'], /three positive sizes/],
    [['in.glb', 'out.glb', '--fit', '4,2,1', '--length', '4'], /only one of/],
    [['in.glb', 'out.glb', '--paint', 'colour:red'], /--paint must be/],
    [['in.glb'], /usage/],
  ]) assert.throws(() => parsePrepArgs(args), want, args.join(' '));
  // glTF, GLB and OBJ take the Node step unless --pose or --blender; FBX takes Blender
  assert.equal(prepStep('car.glb'), 'node');
  assert.equal(prepStep('car.GLTF'), 'node');
  assert.equal(prepStep('car.glb', { pose: true }), 'blender');
  assert.equal(prepStep('car.glb', { blender: true }), 'blender');
  assert.equal(prepStep('car.fbx'), 'blender');
  assert.equal(prepStep('car.obj'), 'node');
  assert.equal(prepStep('car.OBJ', { blender: true }), 'blender');
  assert.equal(parsePrepArgs(['in.obj', 'out.glb']).input, 'in.obj');
  const sh = readFileSync(join(tools, 'convert.sh'), 'utf8');
  assert.match(sh, /prep-gltf\.mjs/);
  assert.match(sh, /--blender\) force_blender=1/);
  assert.match(sh, /\*\.obj\|\*\.OBJ\) \[ -n "\$pose" \]/);
});

test('OBJ and MTL text become parts with one primitive per material, polygons split into triangles', () => {
  // @verifies AST-20
  const obj = [
    '# a body quad and an axle of two wheels, as Quaternius exports them', 'mtllib Car.mtl',
    'o Car_Body', 'v -1 0 -2', 'v 1 0 -2', 'v 1 1 2', 'v -1 1 2', 'vn 0 1 0', 'vt 0 0', 'vt 1 1',
    'usemtl Blue', 'f 1/1/1 2/2/1 3/2/1 4/1/1',
    'usemtl Glass', 'f -4//1 -2//1 -1//1',
    'o Car_BackWheels', 'v -0.9 0 1', 'v -0.7 0 1', 'v -0.8 0.3 1', 'v 0.7 0 1', 'v 0.9 0 1', 'v 0.8 0.3 1',
    'usemtl Black', 'f 5 6 7', 'f 8 9 10',
  ].join('\n');
  const parts = parseObj(obj);
  assert.deepEqual(parts.map((p) => p.name), ['Car_Body', 'Car_BackWheels']);
  const [body, axle] = parts;
  assert.deepEqual(body.prims.map((p) => p.material), ['Blue', 'Glass']);
  assert.deepEqual(Array.from(body.prims[0].indices), [0, 1, 2, 0, 2, 3], 'a quad is two triangles');
  assert.ok(body.prims[0].attributes.NORMAL && body.prims[0].attributes.TEXCOORD_0, 'normals and texture coordinates kept');
  assert.equal(body.prims[0].attributes.TEXCOORD_0[3], 0, 'v flipped to glTF');
  assert.equal(body.prims[1].attributes.TEXCOORD_0, undefined, 'no texture coordinates where the faces give none');
  assert.deepEqual(Array.from(body.prims[1].attributes.POSITION), [-1, 0, -2, 1, 1, 2, -1, 1, 2], 'negative indices count back from the last vertex');
  assert.equal(axle.prims[0].attributes.NORMAL, undefined);
  assert.throws(() => parseObj('v 0 0 0\nf 1 2 3'), /vertex 2 is not defined/);
  assert.deepEqual(mtlLibs(obj), ['Car.mtl']);
  const mtl = parseMtl('newmtl Blue\nKd 0.2 0.4 0.6\nnewmtl Glass\nKd 0.1 0.1 0.1\nd 0.5\nnewmtl Tinted\nTr 0.25');
  assert.deepEqual(mtl.Blue, { colour: [0.2, 0.4, 0.6], alpha: 1 });
  assert.equal(mtl.Glass.alpha, 0.5);
  assert.equal(mtl.Tinted.alpha, 0.75);
  // one object holding both rear wheels is split at the centre line into a left and a right wheel
  const [left, right] = splitAtX(axle.prims, 0);
  assert.equal(left.length, 1);
  assert.ok(Array.from(left[0].attributes.POSITION).filter((_, i) => i % 3 === 0).every((x) => x < 0));
  assert.ok(Array.from(right[0].attributes.POSITION).filter((_, i) => i % 3 === 0).every((x) => x > 0));
  assert.deepEqual(Array.from(right[0].indices), [0, 1, 2], 'each side keeps only its own vertices');
});

test('turning, mirroring and scaling move positions, normals and winding', () => {
  // @verifies AST-20
  // each --forward axis is brought to -z (the Blender step's axis names: +y is glTF -z, -y is glTF +z)
  const dir = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 0, -1], '-y': [0, 0, 1] };
  for (const [axis, v] of Object.entries(dir)) {
    const p = { attributes: { POSITION: Float32Array.from(v) }, indices: Uint32Array.from([0, 0, 0]) };
    transformPrim(p, rotationY(FORWARD_TURN[axis]));
    assert.ok(near(p.attributes.POSITION[0], 0) && near(p.attributes.POSITION[2], -1), `${axis} -> ${[...p.attributes.POSITION]}`);
  }
  const tri = { attributes: { POSITION: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), NORMAL: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]) }, indices: Uint32Array.from([0, 1, 2]) };
  transformPrim(tri, scaling(-1, 1, 1));
  assert.deepEqual([...tri.indices], [2, 1, 0], 'a mirror flips the winding');
  assert.ok(near(tri.attributes.NORMAL[2], 1), 'the normal still faces the viewer after the winding flip');
  const n = { attributes: { POSITION: new Float32Array(3), NORMAL: Float32Array.from([Math.SQRT1_2, Math.SQRT1_2, 0]) }, indices: Uint32Array.from([0, 0, 0]) };
  transformPrim(n, scaling(2, 1, 1));
  assert.ok(near(Math.hypot(...n.attributes.NORMAL), 1), 'normals stay unit length');
  assert.ok(n.attributes.NORMAL[1] > n.attributes.NORMAL[0], 'normals follow the inverse transpose');
  const m = multiply(translation(1, 2, 3), scaling(2, 2, 2));
  const q = { attributes: { POSITION: Float32Array.from([1, 1, 1]) }, indices: Uint32Array.from([0, 0, 0]) };
  transformPrim(q, m);
  assert.deepEqual([...q.attributes.POSITION], [3, 4, 5]);
  assert.deepEqual(unitFactor(450), { factor: 0.01, warning: 'largest size 450.0 looks like centimetres; scaled by 0.01' });
  assert.equal(unitFactor(0.05).factor, 100);
  assert.equal(unitFactor(4.5).factor, 1);
  assert.equal(unitFactor(4.5, '2').factor, 2);
  assert.deepEqual(fitScales([2, 1.5, 4], { fit: [4.6, 1.8, 1.45] }), [0.9, 1.45 / 1.5, 1.15]);
  assert.deepEqual(fitScales([2, 1.5, 4], { length: 8 }), [2, 2, 2]);
  assert.deepEqual(fitScales([2, 1.5, 4], { height: 3 }), [2, 2, 2]);
  assert.equal(fitScales([2, 1.5, 4], {}), null);
});

test('wheel parts are grouped by position, spare wheels stay with the body, prims join by material', () => {
  // @verifies AST-20
  const items = [
    { key: 'tyre_fl', bounds: [[-1, 0, -1.6], [-0.8, 0.6, -1]] }, { key: 'rim_fl', bounds: [[-0.95, 0.1, -1.5], [-0.85, 0.5, -1.1]] },
    { key: 'tyre_rr', bounds: [[0.8, 0, 1], [1, 0.6, 1.6]] },
    { key: 'spare', bounds: [[-0.3, 0.5, 2.1], [0.3, 1.1, 2.3]] },
  ];
  const clusters = clusterWheels(items, 0.2);
  assert.deepEqual(clusters.map((c) => c.keys), [['tyre_fl', 'rim_fl'], ['tyre_rr'], ['spare']]);
  const { wheels, lifted } = splitLiftedWheels(clusters);
  assert.deepEqual(wheels.map((c) => c.keys[0]), ['tyre_fl', 'tyre_rr']);
  assert.deepEqual(lifted.map((c) => c.keys[0]), ['spare']);
  const a = box([0, 0, 0], [1, 1, 1], 'red');
  const b = box([2, 0, 0], [3, 1, 1], 'red');
  const c = box([4, 0, 0], [5, 1, 1], 'blue');
  const joined = joinPrims([a, b, c]);
  assert.equal(joined.length, 2);
  const red = joined.find((p) => p.material === 'red');
  assert.equal(red.indices.length, 72);
  assert.equal(red.attributes.POSITION.length, 48);
  assert.equal(Math.max(...red.indices), 15);
  assert.deepEqual(primBounds([red]), [[0, 0, 0], [3, 1, 1]]);
  // paint names: the chosen material becomes paint; other paint* colours are renamed so apps do not repaint them
  const names = paintNames(['paintRed', 'paintWhite.003', 'plastic', 'window', 'paintRed.001'], '^paintRed');
  assert.deepEqual(Object.fromEntries(names), { paintRed: 'paint', 'paintWhite.003': 'fixed_paintWhite.003', 'paintRed.001': 'paint.2' });
  assert.deepEqual(Object.fromEntries(paintNames(['paintWhite', 'glass'], null)), { paintWhite: 'fixed_paintWhite' });
  assert.throws(() => paintNames(['glass'], 'paint'), /no material matches/);
});

test('texture paint moves the body colour to a paint prim with its shading in vertex colours', () => {
  // @verifies AST-20
  // left half of the atlas is a red body colour in two shades, right half grey trim
  const sample = (u, v) => (u < 0.5 ? (v < 0.5 ? [0.8, 0.1, 0.1] : [0.4, 0.05, 0.05]) : [0.5, 0.5, 0.5]);
  const withUv = (prim, uvs) => { prim.attributes.TEXCOORD_0 = Float32Array.from(uvs.flat()); return prim; };
  // the body box: four corners in the light red, four in the dark red; the trim box all grey
  const body = withUv(box([0, 0, 0], [2, 1, 4], 'atlas'), [[0.1, 0.1], [0.2, 0.1], [0.2, 0.8], [0.1, 0.8], [0.1, 0.1], [0.2, 0.1], [0.2, 0.8], [0.1, 0.8]]);
  const trim = withUv(box([0, 0, 4], [2, 0.5, 4.2], 'atlas'), Array(8).fill([0.8, 0.5]));
  const parts = [{ name: 'body', prims: [body, trim] }];
  const res = paintByTexture(parts, 'auto', () => sample);
  assert.equal(res.hue, 0);
  assert.equal(res.faces, 12);
  const painted = parts[0].prims.filter((x) => x.material === PAINT);
  assert.equal(painted.length, 1);
  assert.equal(painted[0].indices.length, 36);
  assert.deepEqual(parts[0].prims.filter((x) => x.material === 'atlas').map((x) => x.indices.length), [36], 'the grey trim stays on the atlas; the emptied body prim is dropped');
  assert.ok(!painted[0].attributes.TEXCOORD_0, 'the paint prim needs no texture coordinates');
  const shades = new Set();
  for (let i = 0; i < painted[0].attributes.COLOR_0.length; i += 4) shades.add(painted[0].attributes.COLOR_0[i].toFixed(3));
  // shade = linear luminance of the corner against the lightest: 1 for the light red, about 0.23 for the dark red
  const sorted = [...shades].map(Number).sort();
  assert.equal(sorted.length, 2);
  assert.equal(sorted[1], 1);
  assert.ok(near(sorted[0], 0.230, 0.002), String(sorted[0]));
  assert.ok(res.colour[0] > res.colour[1] * 5, `paint colour is red: ${res.colour}`);
  const greyPart = () => { const b = box([0, 0, 0], [1, 1, 1], 'g'); b.attributes.TEXCOORD_0 = new Float32Array(16).fill(0.9); return [{ name: 'b', prims: [b] }]; };
  assert.throws(() => paintByTexture(greyPart(), 'auto', () => sample), /no saturated colour/);
  assert.throws(() => paintByTexture(greyPart(), '#2050ff', () => sample), /no faces match/);
  assert.throws(() => paintByTexture([{ name: 'b', prims: [box([0, 0, 0], [1, 1, 1])] }], 'auto', () => null), /needs a textured model/);
});

test('arrange: wheels get their own nodes about their centres, origin on the ground under the axles, size fitted', () => {
  // @verifies AST-20
  // A car in a centimetre file facing glTF +z (--forward -y), on stilts 10 cm above zero, with a spare wheel on the tailgate.
  const cm = (prim) => transformPrim(prim, scaling(100, 100, 100));
  const parts = [
    { name: 'Body', meshName: 'Body', prims: [cm(box([-0.9, 0.2, -2.3], [0.9, 1.5, 2.3], 'paint'))] },
    { name: 'Glass', meshName: 'Glass', prims: [cm(box([-0.8, 1.0, -0.5], [0.8, 1.4, 1.0], 'glass'))] },
    { name: 'wheel_frontLeft', meshName: 'w', prims: [cm(wheel([0.8, 0.4, 1.5], 0.3))] },
    { name: 'wheel_frontRight', meshName: 'w', prims: [cm(wheel([-0.8, 0.4, 1.5], 0.3))] },
    { name: 'wheel_backLeft', meshName: 'w', prims: [cm(wheel([0.8, 0.4, -1.3], 0.3))] },
    { name: 'wheel_backRight', meshName: 'w', prims: [cm(wheel([-0.8, 0.4, -1.3], 0.3))] },
    { name: 'wheel_spare', meshName: 'w', prims: [cm(wheel([0, 0.9, -2.4], 0.3))] },
  ];
  const report = { warnings: [] };
  const { nodes } = arrange(parts, { scale: 'auto', forward: '-y', fit: [4.6, 1.8, 1.4] }, report);
  assert.equal(report.scale, 0.01);
  assert.match(report.warnings.join('\n'), /centimetres/);
  assert.match(report.warnings.join('\n'), /wheel_spare does not reach the ground; kept with the body/);
  assert.deepEqual(nodes.map((n) => n.name), ['body', 'wheel_0', 'wheel_1', 'wheel_2', 'wheel_3']);
  assert.deepEqual(nodes[0].prims.map((p) => p.material).sort(), ['glass', 'paint', 'tyre'], 'one prim per material in the body (spare tyre included)');
  const world = (n) => { const [lo, hi] = primBounds(n.prims); return [lo.map((v, i) => v + n.translation[i]), hi.map((v, i) => v + n.translation[i])]; };
  const [lo, hi] = primBounds(nodes.flatMap((n) => { const [a, b] = world(n); return [{ attributes: { POSITION: Float32Array.from([...a, ...b]) }, indices: Uint32Array.from([0, 1, 1]) }]; }));
  assert.ok(near(lo[1], 0), `on the ground: ${lo[1]}`);
  assert.ok(near(hi[2] - lo[2], 4.6, 1e-3) && near(hi[0] - lo[0], 1.8, 1e-3) && near(hi[1] - lo[1], 1.4, 1e-3), `fitted: ${hi.map((v, i) => v - lo[i])}`);
  const wheels = nodes.filter((n) => n.wheel);
  for (const w of wheels) {
    const [a, b] = primBounds(w.prims);
    assert.ok(a.every((v, i) => near(v, -b[i])), `${w.name} geometry is about its centre`);
    assert.ok(near(b[1] - a[1], b[2] - a[2]), `${w.name} stays round`);
    assert.ok(near(w.translation[1] - (b[1] - a[1]) / 2, 0, 1e-3), `${w.name} touches the ground`);
  }
  const zs = wheels.map((w) => w.translation[2]);
  const xs = wheels.map((w) => w.translation[0]);
  assert.ok(near(Math.min(...zs) + Math.max(...zs), 0), 'origin half way between the axles');
  assert.ok(near(Math.min(...xs) + Math.max(...xs), 0), 'origin between the left and right wheels');
  // front wheels (from the file's +z) are now at -z; the file's left wheels (+x facing +z) are at -x
  const fl = wheels.find((w) => w.sources[0] === 'wheel_frontLeft');
  assert.ok(fl.translation[2] < 0 && fl.translation[0] < 0, `front left at ${fl.translation}`);
  // --no-join keeps body parts apart
  const parts2 = [
    { name: 'Body', prims: [box([-0.9, 0, -2.3], [0.9, 1.5, 2.3])] }, { name: 'Glass', prims: [box([-0.8, 1, -0.5], [0.8, 1.4, 1])] },
  ];
  assert.deepEqual(arrange(parts2, { join: false }).nodes.map((n) => n.name), ['Body', 'Glass']);
  assert.match(arrange([{ name: 'Body', prims: [box([-1, 0, -2], [1, 1, 2])] }], {}).report.warnings.join(), /no wheels found/);
  // an axle object (both rear wheels in one mesh) becomes two wheels
  const axleParts = [
    { name: 'Car_Body', prims: [box([-0.9, 0.2, -2.3], [0.9, 1.4, 2.3])] },
    { name: 'Car_FrontLeftWheel', prims: [wheel([0.8, 0.3, 1.5])] }, { name: 'Car_FrontRightWheel', prims: [wheel([-0.8, 0.3, 1.5])] },
    { name: 'Car_BackWheels', prims: [joinPrims([wheel([0.8, 0.3, -1.4]), wheel([-0.8, 0.3, -1.4])])[0]] },
  ];
  const axleReport = { warnings: [] };
  const axleNodes = arrange(axleParts, { forward: '-y', wheel: 'Wheels?' }, axleReport).nodes;
  assert.equal(axleNodes.filter((n) => n.wheel).length, 4);
  assert.match(axleReport.warnings.join('\n'), /split Car_BackWheels, which holds the wheels of both sides/);
  assert.throws(() => arrange([{ name: 'x', prims: [] }], {}), /nothing left/);
});

const installed = existsSync(join(tools, 'node_modules', '@gltf-transform', 'core'));

test('prep-gltf.mjs turns a glTF file into a model optimize.mjs and check.mjs accept', { skip: installed ? false : 'run npm ci --prefix tools/fbx-to-glb first' }, async () => {
  // @verifies AST-20
  const { Document, NodeIO } = createRequire(join(tools, 'package.json'))('@gltf-transform/core');
  const work = mkdtempSync(join(tmpdir(), 'prep-gltf-test-'));
  try {
    // A car built in memory: 1 unit = 1 m, facing +z, under a parent that lifts it 0.5 m;
    // mirrored left wheels (scale -1) sharing one mesh; a camera, a collision mesh, an LOD copy,
    // a badge node, a decal material and two paint colours.
    const doc = new Document();
    const buf = doc.createBuffer();
    const meshOf = (name, prims) => {
      const mesh = doc.createMesh(name);
      for (const p of prims) {
        const prim = doc.createPrimitive()
          .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(p.attributes.POSITION).setBuffer(buf))
          .setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint16Array.from(p.indices)).setBuffer(buf))
          .setMaterial(p.mat);
        mesh.addPrimitive(prim);
      }
      return mesh;
    };
    const mat = (name, c) => doc.createMaterial(name).setBaseColorFactor([...c, 1]);
    const paintBlue = mat('paintBlue', [0.1, 0.2, 0.8]);
    const paintWhite = mat('paintWhite', [0.9, 0.9, 0.9]);
    const decal = mat('Side_Decal', [1, 1, 0]);
    const tyre = mat('carTire', [0.1, 0.1, 0.1]);
    const P = (b, m) => ({ ...b, mat: m });
    const scene = doc.createScene('Scene');
    doc.getRoot().setDefaultScene(scene);
    const parent = doc.createNode('tmpParent').setTranslation([0, 0.5, 0]);
    scene.addChild(parent);
    parent.addChild(doc.createNode('body').setMesh(meshOf('body', [P(box([-0.75, 0.1, -2], [0.75, 1.4, 2]), paintBlue), P(box([-0.7, 1.0, -1], [0.7, 1.45, 0.5]), paintWhite), P(box([0.76, 0.5, 0], [0.77, 0.6, 0.5]), decal)])));
    const wmesh = meshOf('wheel_frontLeft', [P(wheel([0, 0, 0], 0.32, 0.22), tyre)]);
    for (const [name, x, z] of [['wheel_frontLeft', 0.7, 1.3], ['wheel_frontRight', -0.7, 1.3], ['wheel_backLeft', 0.7, -1.3], ['wheel_backRight', -0.7, -1.3]]) {
      parent.addChild(doc.createNode(name).setMesh(wmesh).setTranslation([x, -0.18, z]).setScale([x > 0 ? -1 : 1, 1, 1]));
    }
    parent.addChild(doc.createNode('UCX_body').setMesh(meshOf('UCX_body', [P(box([-1, 0, -2], [1, 1.5, 2]), null)])));
    parent.addChild(doc.createNode('body_LOD1').setMesh(meshOf('body_LOD1', [P(box([-1, 0, -2], [1, 1.5, 2]), paintBlue)])));
    parent.addChild(doc.createNode('Badge_Front').setMesh(meshOf('Badge_Front', [P(box([-0.1, 0.6, 2], [0.1, 0.7, 2.01]), paintWhite)])));
    parent.addChild(doc.createNode('Camera').setCamera(doc.createCamera('cam').setType('perspective').setYFov(0.8).setZNear(0.1)));
    const input = join(work, 'car.glb');
    await new NodeIO().write(input, doc);

    const raw = join(work, 'car.raw.glb');
    const reportFile = join(work, 'report.json');
    const prep = spawnSync(process.execPath, [join(tools, 'prep-gltf.mjs'), input, raw, '--forward', '-y', '--fit', '4.5,1.8,1.5', '--paint', 'material:^paintBlue', '--report', reportFile], { encoding: 'utf8' });
    assert.equal(prep.status, 0, prep.stderr + prep.stdout);
    const report = JSON.parse(readFileSync(reportFile, 'utf8'));
    const removed = report.removed.map((r) => `${r.kind}:${r.name}`);
    for (const want of ['camera:cam', 'collision:UCX_body', 'lod:body_LOD1', 'object:Badge_Front', 'material:Side_Decal']) assert.ok(removed.includes(want), `${want} in ${removed}`);
    assert.match(report.warnings.join('\n'), /paintWhite to fixed_paintWhite/);
    assert.deepEqual(report.paint, { mode: 'material', materials: ['paintBlue'] });

    const back = await new NodeIO().read(raw);
    const names = back.getRoot().listNodes().map((n) => n.getName()).sort();
    assert.deepEqual(names, ['body', 'wheel_0', 'wheel_1', 'wheel_2', 'wheel_3']);
    assert.deepEqual(back.getRoot().listMaterials().map((m) => m.getName()).sort(), ['carTire', 'fixed_paintWhite', 'paint']);
    assert.equal(back.getRoot().listCameras().length, 0);
    for (const n of back.getRoot().listNodes().filter((x) => /^wheel_/.test(x.getName()))) assert.equal(n.getExtras().dw_wheel, true);

    const out = join(work, 'models');
    const opt = spawnSync(process.execPath, [join(tools, 'optimize.mjs'), 'test-car', raw, '--out', out, '--kind', 'sedan', '--name', 'Test car', '--license', 'CC0-1.0', '--author', 'Test', '--source-page', 'https://example.org/car', '--checked', '2026-12-22'], { encoding: 'utf8' });
    assert.equal(opt.status, 0, opt.stderr + opt.stdout);
    const check = spawnSync(process.execPath, [join(tools, 'check.mjs'), join(out, 'test-car')], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr + check.stdout);
    assert.match(check.stdout, /all checks pass/);
    const side = JSON.parse(readFileSync(join(out, 'test-car', 'test-car.json'), 'utf8'));
    assert.deepEqual(side.wheels.map((w) => w.node), ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']);
    assert.equal(side.dimensions.length, 4.5);
    assert.equal(side.dimensions.width, 1.8);
    assert.equal(side.dimensions.height, 1.5);
    assert.equal(side.paint.material, 'paint');
    const fl = side.wheels.find((w) => w.node === 'wheel_fl');
    assert.ok(fl.centre[0] < 0 && fl.centre[2] < 0, 'the file\'s front left wheel is at -x, -z');
    assert.ok(near(fl.centre[1], fl.radius, 0.002), 'wheels touch the ground');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
