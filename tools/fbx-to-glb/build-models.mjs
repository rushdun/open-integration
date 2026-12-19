#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Builds every third-party model listed in vehicles/models/sources.json:
// fetches each pack from its author's repository at the listed commit,
// converts each model with convert.mjs, copies the pack's licence text next
// to the model, and writes vehicles/models/index.json and the credits table
// in CREDITS.md.
//
//   node tools/fbx-to-glb/build-models.mjs [--only <id>] [--cache <dir>] [--index-only]
//
// Needs git, Node.js and Blender (or BLENDER_PYTHON), as convert.mjs does.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, licenseProblem, validateId, KINDS } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const modelsDir = join(repo, 'vehicles', 'models');

/** Checks the sources list; returns a list of problems. */
export function checkSources(src) {
  const p = [];
  if (src.format !== 'drive-model-sources' || src.version !== 1) p.push('sources.json is not drive-model-sources version 1');
  for (const [name, pack] of Object.entries(src.packs || {})) {
    for (const k of ['title', 'author', 'sourcePage', 'download', 'commit', 'license', 'licenseFiles', 'licenseStatement', 'attribution', 'checked']) {
      if (!pack[k] || (Array.isArray(pack[k]) && !pack[k].length)) p.push(`${name}: no ${k}`);
    }
    const lp = licenseProblem(pack.license);
    if (lp) p.push(`${name}: ${lp}`);
    if (pack.commit && !/^[0-9a-f]{40}$/.test(pack.commit)) p.push(`${name}: commit must be a full sha`);
    if (pack.download && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(pack.download)) p.push(`${name}: download must be a GitHub repository address`);
  }
  const ids = new Set();
  for (const m of src.models || []) {
    try { validateId(m.id); } catch (e) { p.push(e.message); }
    if (ids.has(m.id)) p.push(`${m.id}: listed twice`);
    ids.add(m.id);
    if (!src.packs?.[m.pack]) p.push(`${m.id}: unknown pack ${m.pack}`);
    if (!KINDS[m.kind]) p.push(`${m.id}: unknown kind ${m.kind}`);
    if (!m.name || !m.file) p.push(`${m.id}: no name or file`);
  }
  return p;
}

/** The licence text kept with a model: whole files, or a section from a heading. */
export function licenseText(pack, read) {
  const parts = [`${pack.title} by ${pack.author}`, `Source: ${pack.sourcePage}`, `Downloaded from: ${pack.download} at commit ${pack.commit}`,
    `Licence: ${pack.license}`, `Licence checked on ${pack.checked}. The source page states: "${pack.licenseStatement}"`, ''];
  for (const f of pack.licenseFiles) {
    let text = read(f.file);
    if (f.from) {
      const i = text.indexOf(f.from);
      if (i < 0) throw new Error(`${f.file}: "${f.from}" not found`);
      text = text.slice(i);
      if (f.to) {
        const j = text.indexOf(f.to);
        if (j > 0) text = text.slice(0, j);
      }
    }
    parts.push(`----- ${f.file}${f.from ? ` (from "${f.from}")` : ''} -----`, text.trimEnd(), '');
  }
  return `${parts.join('\n')}\n`;
}

const cell = (s) => String(s).replace(/\|/g, '\\|');

/** The credits table for CREDITS.md. */
export function creditsTable(manifest, src) {
  const rows = ['| Kind | Model | Folder | Author | Source page | Licence | Credit |', '|---|---|---|---|---|---|---|'];
  for (const m of manifest.models) {
    const entry = (src.models || []).find((x) => x.id === m.id);
    const pack = entry ? src.packs[entry.pack] : null;
    const credit = m.creditRequired ? m.attribution : `CC0, no credit required; thanks to ${m.author}.`;
    rows.push(`| ${m.kind} | ${cell(m.name)} | vehicles/models/${m.id} | ${cell(m.author)} | ${pack ? pack.sourcePage : m.sourcePage || 'own work'} | ${m.license} | ${cell(credit)} |`);
  }
  return rows.join('\n');
}

export function replaceBetween(text, start, end, body) {
  const a = text.indexOf(start);
  const b = text.indexOf(end);
  if (a < 0 || b < a) throw new Error(`markers ${start} and ${end} not found`);
  return `${text.slice(0, a + start.length)}\n${body}\n${text.slice(b)}`;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.error) throw new Error(`${cmd} could not start: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 2).join(' ')} failed (exit ${r.status})`);
}

function fetchPack(name, pack, cache) {
  const dir = join(cache, `${name}-${pack.commit.slice(0, 12)}`);
  if (existsSync(join(dir, '.git'))) return dir;
  mkdirSync(dir, { recursive: true });
  run('git', ['init', '-q', dir]);
  run('git', ['-C', dir, 'fetch', '-q', '--depth', '1', pack.download, pack.commit]);
  run('git', ['-C', dir, 'checkout', '-q', 'FETCH_HEAD']);
  return dir;
}

function writeIndex(src) {
  const sidecars = readdirSync(modelsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(modelsDir, d.name, `${d.name}.json`)))
    .map((d) => JSON.parse(readFileSync(join(modelsDir, d.name, `${d.name}.json`), 'utf8')))
    .filter((s) => s.kind);
  const manifest = buildManifest(sidecars);
  writeFileSync(join(modelsDir, 'index.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  const credits = join(repo, 'CREDITS.md');
  writeFileSync(credits, replaceBetween(readFileSync(credits, 'utf8'), '<!-- models:start -->', '<!-- models:end -->', creditsTable(manifest, src)));
  console.log(`[build-models] wrote vehicles/models/index.json (${manifest.models.length} models) and the CREDITS.md table`);
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const only = arg('--only');
  const cache = resolve(arg('--cache') || join(tmpdir(), 'drive-assets-sources'));
  const src = JSON.parse(readFileSync(join(modelsDir, 'sources.json'), 'utf8'));
  const problems = checkSources(src);
  if (problems.length) throw new Error(problems.join('\n'));
  if (!argv.includes('--index-only')) {
    for (const m of src.models) {
      if (only && m.id !== only) continue;
      const pack = src.packs[m.pack];
      const dir = fetchPack(m.pack, pack, cache);
      const out = join(modelsDir, m.id);
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, 'LICENSE-source.txt'), licenseText(pack, (f) => readFileSync(join(dir, f), 'utf8')));
      run(process.execPath, [join(here, 'convert.mjs'), m.id, join(dir, m.file), '--out', modelsDir, '--kind', m.kind, '--name', m.name,
        '--license', pack.license, '--author', pack.author, '--source-page', pack.sourcePage, '--attribution', pack.attribution,
        '--checked', pack.checked, ...(m.options || [])], { cwd: repo });
    }
  }
  writeIndex(src);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) {
    console.error(`build-models: ${e.message}`);
    process.exit(1);
  }
}
