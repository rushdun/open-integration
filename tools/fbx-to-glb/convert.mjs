#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// One command for the whole model pipeline (any platform):
//
//   node tools/fbx-to-glb/convert.mjs <id> <file.fbx|.glb|.gltf|.obj> [options]
//
// Runs the preparation step, then optimize.mjs, then check.mjs. For glTF, GLB
// and OBJ input the preparation step is prep-gltf.mjs (Node, no Blender needed);
// for FBX input, with --pose, or with --blender it is blender_import.py
// in headless Blender. Preparation options: --scale, --forward, --wheel,
// --no-join, --pose (Blender only), --no-root-transform (Node only), --fit,
// --length, --height, --paint. Optimiser options: --out, --kind,
// --budgets, --textures, --lod-step, --no-webp, --no-textures, --draco, --name,
// --blueprint, --source, --license, --license-url, --license-note, --author, --source-page,
// --attribution, --checked, --vehicle. --deny goes to both. --keep-raw <file>
// keeps the intermediate glb. --blender uses the Blender step for glTF and
// GLB too. Set BLENDER to the Blender executable, or BLENDER_PYTHON to a
// Python with the bpy module.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, copyFileSync, statSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, NO_BLENDER, blenderCandidates, validateId } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const BLENDER_OPTS = new Set(['--scale', '--forward', '--wheel', '--pose', '--fit', '--length', '--height', '--paint']);
const BLENDER_FLAGS = new Set(['--no-join']);
// options of the Node preparation step only
const NODE_FLAGS = new Set(['--no-root-transform']);

/** Which preparation step a file takes: 'node' for glTF, GLB and OBJ (unless --pose or --blender), else 'blender'. */
export function prepStep(input, { pose = false, blender = false } = {}) {
  return /\.(gltf|glb|obj)$/i.test(input) && !pose && !blender ? 'node' : 'blender';
}
const OPT_OPTS = new Set(['--out', '--kind', '--budgets', '--textures', '--lod-step', '--name', '--blueprint', '--source',
  '--license', '--license-url', '--license-note', '--author', '--source-page', '--attribution', '--checked', '--vehicle']);
const OPT_FLAGS = new Set(['--no-webp', '--no-textures', '--chain', '--draco']);

function isFile(p) {
  try { return statSync(p).isFile(); } catch { return false; }
}

export function findBlender(env = process.env, platform = process.platform) {
  if (env.BLENDER_PYTHON) {
    return isFile(env.BLENDER_PYTHON) ? { python: env.BLENDER_PYTHON } : null;
  }
  const pathDirs = (env.PATH || env.Path || '').split(delimiter);
  for (const c of blenderCandidates({ env, platform, pathDirs, home: homedir() })) if (isFile(c)) return { blender: c };
  return null;
}

function run(cmd, args, label) {
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  if (r.error) throw new Error(`${label} could not start: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${label} failed (exit ${r.status})`);
}

function main() {
  const argv = process.argv.slice(2);
  const pos = [];
  const bl = [];
  const opt = [];
  let keepRaw = null;
  let deny = DEFAULTS.deny;
  let forceBlender = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (BLENDER_OPTS.has(a)) bl.push(a, val());
    else if (BLENDER_FLAGS.has(a) || NODE_FLAGS.has(a)) bl.push(a);
    else if (OPT_OPTS.has(a)) opt.push(a, val());
    else if (OPT_FLAGS.has(a)) opt.push(a);
    else if (a === '--deny') deny = val();
    else if (a === '--keep-raw') keepRaw = val();
    else if (a === '--blender') forceBlender = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else pos.push(a);
  }
  if (pos.length !== 2) throw new Error('usage: node tools/fbx-to-glb/convert.mjs <id> <file.fbx|.glb|.gltf|.obj> [options]');
  const [id, input] = pos;
  validateId(id);
  if (!isFile(input)) throw new Error(`${input} not found`);

  const step = prepStep(input, { pose: bl.includes('--pose'), blender: forceBlender });
  const found = step === 'blender' ? findBlender() : null;
  const nodeOnly = bl.filter((a) => NODE_FLAGS.has(a));
  if (step === 'blender' && nodeOnly.length) throw new Error(`${nodeOnly.join(', ')} is an option of the Node preparation step, for glTF, GLB and OBJ input without --pose or --blender`);
  if (step === 'blender' && !found) throw new Error(NO_BLENDER);
  if (!existsSync(join(here, 'node_modules', '@gltf-transform', 'core'))) {
    console.log('[convert] installing the optimiser packages (once)');
    run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--no-audit', '--no-fund', '--prefix', here], 'npm ci');
  }

  const work = mkdtempSync(join(tmpdir(), 'model-pipeline-'));
  try {
    const raw = join(work, `${id}.raw.glb`);
    if (step === 'node') {
      run(process.execPath, [join(here, 'prep-gltf.mjs'), resolve(input), raw, '--deny', deny, '--report', join(work, 'report.json'), ...bl], 'Preparation step');
    } else {
      const script = join(here, 'blender_import.py');
      const tail = ['--', resolve(input), raw, '--deny', deny, '--report', join(work, 'report.json'), ...bl];
      if (found.python) run(found.python, [script, ...tail], 'Blender step');
      else run(found.blender, ['-b', '--factory-startup', '-noaudio', '--python-exit-code', '1', '-P', script, ...tail], 'Blender step');
    }
    if (keepRaw) copyFileSync(raw, keepRaw);
    const outIdx = opt.indexOf('--out');
    const out = outIdx >= 0 ? opt[outIdx + 1] : DEFAULTS.outDir;
    run(process.execPath, [join(here, 'optimize.mjs'), id, raw, '--deny', deny, ...opt], 'Optimiser');
    run(process.execPath, [join(here, 'check.mjs'), join(out, id), '--deny', deny], 'Check');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) {
    console.error(`convert: ${e.message}`);
    process.exit(1);
  }
}
