#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Checks a pull request that adds or changes a real vehicle model: the title
// format, the fields of the vehicle-model template, Signed-off-by on every
// commit, the model folder layout and the sidecar metadata. The asset check
// (tools/fbx-to-glb/check.mjs) runs separately on the folders it lists.
// No dependencies; reads the pull request from the GitHub event payload.
//
//   node tools/pr/check-vehicle-pr.mjs --event <event.json> --files <changed.txt>
//     [--commits <log.txt>] [--root <repo>] [--models-out <file>]
//
// <changed.txt>: one changed path per line. <log.txt>: per commit "%H%n%P%n%B"
// followed by a NUL byte (git log --format='%H%n%P%n%B%x00').

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BODY_TYPES, deniedNames, realModelId, realSidecarProblems, scaleProblems, vehicleMetaProblems } from '../fbx-to-glb/lib.mjs';

export const TEMPLATE_MARKER = '<!-- vehicle-model-template -->';
export const TITLE_FORMAT = 'vehicle(<make>-<model>-<year>): add <body type>';
const TITLE = /^vehicle\(((?:[a-z0-9]+-){2,}(\d{4}))\): add ([a-z]+)$/;

// The template's sections, in order. Every one is required.
export const SECTIONS = Object.freeze([
  'Make', 'Model', 'Year', 'Body type', 'Files added', 'Scale and axes', 'Polygon and texture budget',
  'Screenshots', 'Rights and provenance', 'Licence acknowledgement',
]);
export const DIMENSION_ROWS = Object.freeze({
  length: 'Length', width: 'Width', height: 'Height', wheelbase: 'Wheelbase', trackFront: 'Track front', trackRear: 'Track rear',
});
export const RIGHTS_CHOICES = Object.freeze({ own: 'Own work', cc: 'Licensed under CC0 or CC BY', other: 'Other' });
export const SCREENSHOTS = Object.freeze(['front-three-quarter', 'side', 'top', 'lods']);
export const SCREENSHOT_BYTES = 1024 * 1024;

const stripComments = (t) => t.replace(/<!--[\s\S]*?-->/g, '');
const CHECKBOX = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/gm;

/** Problems with the pull request title; also returns its parts. */
export function parseTitle(title) {
  const m = TITLE.exec(String(title || '').trim());
  if (!m) return { problems: [`title must be "${TITLE_FORMAT}" in lower case, for example "vehicle(make-model-2024): add hatchback"`] };
  const problems = [];
  if (!BODY_TYPES.includes(m[3])) problems.push(`title body type ${m[3]} is not one of ${BODY_TYPES.join(', ')}`);
  return { problems, id: m[1], year: Number(m[2]), bodyType: m[3] };
}

/** The template's "### Heading" sections, comments removed: Map heading -> text. */
export function parseSections(body) {
  const out = new Map();
  const text = stripComments(String(body || '').replace(/\r\n/g, '\n'));
  const parts = text.split(/^###\s+(.+?)\s*$/m);
  for (let i = 1; i < parts.length; i += 2) out.set(parts[i].trim(), parts[i + 1].trim());
  return out;
}

export function checkboxes(text) {
  return [...String(text).matchAll(CHECKBOX)].map((m) => ({ checked: m[1] !== ' ', label: m[2].trim() }));
}

const number = (cell) => {
  const m = /^(\d+(?:\.\d+)?)\s*(m)?$/.exec(String(cell || '').trim());
  return m ? Number(m[1]) : null;
};

/** Stated and measured dimensions from the Scale and axes table. */
export function parseDimensions(text) {
  const stated = {};
  const measured = {};
  for (const line of String(text).split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    const key = Object.keys(DIMENSION_ROWS).find((k) => DIMENSION_ROWS[k].toLowerCase() === (cells[0] || '').toLowerCase());
    if (!key) continue;
    stated[key] = number(cells[1]);
    measured[key] = number(cells[2]);
  }
  return { stated, measured };
}

const plain = (text) => String(text).split('\n').filter((l) => !/^\s*[-*]\s+\[[ xX]\]/.test(l)).join('\n').trim();
const placeholders = (text) => [...String(text).matchAll(/<(?!https?:)([a-z][a-z ,.'/-]*)>/gi)].map((m) => m[0]);

/** Problems with the template fields; also returns the fields read. */
export function checkBody(body, title = {}) {
  const p = [];
  const s = parseSections(body);
  if (!String(body || '').includes(TEMPLATE_MARKER)) p.push('the body does not use the vehicle-model template (.github/PULL_REQUEST_TEMPLATE/vehicle-model.md)');
  for (const h of SECTIONS) if (!s.has(h)) p.push(`section "### ${h}" is missing`);
  const field = (h) => (s.get(h) || '').trim();
  const fields = { make: field('Make'), model: field('Model'), year: field('Year'), bodyType: field('Body type').toLowerCase() };
  for (const [k, h] of [['make', 'Make'], ['model', 'Model'], ['year', 'Year'], ['bodyType', 'Body type']]) {
    if (!fields[k] || /^_?no response_?$/i.test(fields[k])) p.push(`${h} is empty`);
    else if (fields[k].includes('\n')) p.push(`${h} must be one line`);
  }
  if (fields.year && !/^\d{4}$/.test(fields.year)) p.push(`Year ${fields.year} is not a four-digit year`);
  if (fields.bodyType && !BODY_TYPES.includes(fields.bodyType)) p.push(`Body type ${fields.bodyType} is not one of ${BODY_TYPES.join(', ')}`);
  if (title.id && fields.make && fields.model && /^\d{4}$/.test(fields.year)) {
    const want = realModelId(fields.make, fields.model, fields.year);
    if (want !== title.id) p.push(`title id ${title.id} does not match Make, Model and Year (${want})`);
  }
  if (title.bodyType && fields.bodyType && title.bodyType !== fields.bodyType) p.push(`title body type ${title.bodyType} differs from Body type ${fields.bodyType}`);

  const files = field('Files added');
  if (title.id && !files.includes(`vehicles/models/${title.id}/`)) p.push(`Files added does not list files under vehicles/models/${title.id}/`);

  const allChecked = (h) => {
    const boxes = checkboxes(s.get(h) || '');
    if (!boxes.length) p.push(`${h} has no checkboxes`);
    for (const b of boxes) if (!b.checked) p.push(`${h}: "${b.label}" is not checked`);
  };
  allChecked('Scale and axes');
  const { stated, measured } = parseDimensions(s.get('Scale and axes') || '');
  for (const [k, label] of Object.entries(DIMENSION_ROWS)) {
    if (!(stated[k] > 0)) p.push(`Scale and axes: stated ${label.toLowerCase()} is empty`);
    if (!(measured[k] > 0)) p.push(`Scale and axes: measured ${label.toLowerCase()} is empty`);
  }
  p.push(...scaleProblems(stated, measured).map((x) => `Scale and axes: ${x}`));

  const budget = field('Polygon and texture budget');
  if (!/all checks pass/.test(budget)) p.push('Polygon and texture budget: paste the check.mjs output ending with "all checks pass"');
  for (const l of [0, 1, 2]) if (!new RegExp(`lod${l}`, 'i').test(budget)) p.push(`Polygon and texture budget: LOD${l} line is missing`);

  allChecked('Screenshots');
  const rights = s.get('Rights and provenance') || '';
  const choices = checkboxes(rights).filter((b) => Object.values(RIGHTS_CHOICES).some((c) => b.label.startsWith(c)));
  const picked = choices.filter((b) => b.checked);
  if (picked.length !== 1) p.push(`Rights and provenance: check exactly one of ${Object.values(RIGHTS_CHOICES).join(', ')}`);
  const choice = picked.length === 1 ? Object.keys(RIGHTS_CHOICES).find((k) => picked[0].label.startsWith(RIGHTS_CHOICES[k])) : null;
  if ((choice === 'cc' || choice === 'other') && !/https:\/\/\S+/.test(picked[0].label + rights)) {
    p.push(`Rights and provenance: ${choice === 'cc' ? 'give the https link to the source page and its licence' : 'give the https link to the proof of rights'}`);
  }
  const statement = plain(rights);
  if (statement.length < 40) p.push('Rights and provenance: the provenance statement is missing');
  const ph = placeholders(statement);
  if (ph.length) p.push(`Rights and provenance: fill in ${[...new Set(ph)].join(', ')}`);
  allChecked('Licence acknowledgement');
  return { problems: p, fields: { ...fields, stated, measured, rights: choice } };
}

/** Problems with the commits: Signed-off-by on each, and one vehicle(<id>) subject. */
export function checkCommits(log, id) {
  const p = [];
  const commits = String(log || '').split('\0').map((c) => c.replace(/^\n+/, '')).filter((c) => c.trim()).map((c) => {
    const [sha, parents, ...rest] = c.split('\n');
    return { sha, merge: parents.trim().split(/\s+/).length > 1, message: rest.join('\n').trim() };
  });
  if (!commits.length) return ['no commits found'];
  for (const c of commits) {
    if (c.merge) continue;
    if (!/^Signed-off-by: .+ <[^<>\s]+@[^<>\s]+>\s*$/m.test(c.message)) p.push(`commit ${c.sha.slice(0, 12)} has no Signed-off-by line (git commit -s)`);
  }
  if (id && !commits.some((c) => c.message.startsWith(`vehicle(${id}): `))) p.push(`no commit subject starts with "vehicle(${id}): "`);
  return p;
}

function walk(dir, base = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = base ? `${base}/${e.name}` : e.name;
    return e.isDirectory() ? [`${rel}/`, ...walk(join(dir, e.name), rel)] : [rel];
  });
}

/** Model folders under vehicles/models/ that a change touches and that are not third-party pack models. */
export function realModelDirs(files, root) {
  const srcFile = join(root, 'vehicles', 'models', 'sources.json');
  const packModels = new Set(existsSync(srcFile) ? (JSON.parse(readFileSync(srcFile, 'utf8')).models || []).map((m) => m.id) : []);
  const dirs = new Set();
  for (const f of files) {
    const m = /^vehicles\/models\/([^/]+)\//.exec(f);
    if (m && !packModels.has(m[1]) && existsSync(join(root, 'vehicles', 'models', m[1]))) dirs.add(m[1]);
  }
  return [...dirs].sort();
}

/** Problems with a real vehicle model folder: layout, file names, metadata and licence note. */
export function checkFolder(root, id, fields = {}) {
  const p = [];
  const dir = join(root, 'vehicles', 'models', id);
  const at = (f) => join(dir, f);
  const required = [`${id}.json`, `${id}.lod0.glb`, `${id}.lod1.glb`, `${id}.lod2.glb`, `source/${id}.glb`, 'source/vehicle.json', 'LICENSE.txt'];
  for (const f of required) if (!existsSync(at(f))) p.push(`${id}: ${f} is missing`);
  const all = existsSync(dir) ? walk(dir) : [];
  for (const shot of SCREENSHOTS) {
    const f = all.find((x) => new RegExp(`^screenshots/${shot}\\.(png|jpg|webp)$`).test(x));
    if (!f) p.push(`${id}: screenshots/${shot}.png (or .jpg, .webp) is missing`);
    else if (statSync(at(f)).size > SCREENSHOT_BYTES) p.push(`${id}: ${f} is over 1 MB`);
  }
  const allowed = new RegExp(`^(${id}\\.json|${id}\\.lod[0-2]\\.glb|LICENSE\\.txt|source/|source/${id}\\.glb|source/vehicle\\.json|screenshots/|screenshots/(${SCREENSHOTS.join('|')})\\.(png|jpg|webp))$`);
  for (const f of all) {
    if (!allowed.test(f)) p.push(`${id}: ${f} is not part of the folder layout`);
    for (const part of f.split('/').filter(Boolean)) {
      if (part !== 'LICENSE.txt' && !/^[a-z0-9][a-z0-9.-]*$/.test(part)) p.push(`${id}: ${f}: names are lower case ascii letters, digits, dots and hyphens`);
    }
    const bad = deniedNames([f.replace(/^.*\//, '')]);
    if (bad.length) p.push(`${id}: ${f} matches the name filter`);
  }
  let sidecar = null;
  let meta = null;
  try { if (existsSync(at(`${id}.json`))) sidecar = JSON.parse(readFileSync(at(`${id}.json`), 'utf8')); } catch (e) { p.push(`${id}: ${id}.json is not valid JSON (${e.message})`); }
  try { if (existsSync(at('source/vehicle.json'))) meta = JSON.parse(readFileSync(at('source/vehicle.json'), 'utf8')); } catch (e) { p.push(`${id}: source/vehicle.json is not valid JSON (${e.message})`); }
  if (meta) p.push(...vehicleMetaProblems(meta).map((x) => `${id}: source/vehicle.json: ${x}`));
  if (sidecar) {
    if (!sidecar.vehicle) p.push(`${id}: ${id}.json has no vehicle block; convert with --vehicle source/vehicle.json`);
    else {
      p.push(...realSidecarProblems(sidecar).map((x) => `${id}: ${id}.json: ${x}`));
      const v = sidecar.vehicle;
      if (meta) {
        for (const k of ['make', 'model', 'modelYear', 'bodyType']) if (v[k] !== meta[k]) p.push(`${id}: ${id}.json ${k} differs from source/vehicle.json`);
        if (sidecar.license !== meta.license) p.push(`${id}: ${id}.json licence differs from source/vehicle.json`);
      }
      if (fields.make && v.make !== fields.make) p.push(`${id}: Make "${fields.make}" differs from the sidecar's "${v.make}"`);
      if (fields.model && v.model !== fields.model) p.push(`${id}: Model "${fields.model}" differs from the sidecar's "${v.model}"`);
      if (fields.year && String(v.modelYear) !== fields.year) p.push(`${id}: Year ${fields.year} differs from the sidecar's ${v.modelYear}`);
      if (fields.bodyType && v.bodyType !== fields.bodyType) p.push(`${id}: Body type ${fields.bodyType} differs from the sidecar's ${v.bodyType}`);
      const rightsFor = { own: ['AGPL-3.0-or-later'], cc: ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-3.0'], other: ['AGPL-3.0-or-later'] };
      if (fields.rights && !rightsFor[fields.rights].includes(sidecar.license)) p.push(`${id}: licence ${sidecar.license} does not fit the rights choice "${RIGHTS_CHOICES[fields.rights]}"`);
      if (existsSync(at('LICENSE.txt'))) {
        const note = readFileSync(at('LICENSE.txt'), 'utf8');
        if (sidecar.license && !note.includes(sidecar.license)) p.push(`${id}: LICENSE.txt does not name the licence ${sidecar.license}`);
        if (!/Provenance:/.test(note)) p.push(`${id}: LICENSE.txt has no "Provenance:" statement`);
      }
    }
  }
  return p;
}

/** Whether the pull request is a vehicle-model pull request. */
export function applies({ title = '', body = '', dirs = [] }) {
  return dirs.length > 0 || String(body).includes(TEMPLATE_MARKER) || /^vehicle\(/.test(String(title).trim());
}

/** All checks for one pull request. Returns { applies, problems, dirs }. */
export function checkPullRequest({ title, body, files, commits, root }) {
  const dirs = realModelDirs(files, root);
  if (!applies({ title, body, dirs })) return { applies: false, problems: [], dirs };
  const t = parseTitle(title);
  const b = checkBody(body, t);
  const problems = [...t.problems, ...b.problems];
  if (t.id && !dirs.includes(t.id)) problems.push(`the pull request does not add or change vehicles/models/${t.id}/`);
  const others = dirs.filter((d) => d !== t.id);
  if (others.length) problems.push(`one model per pull request: also changes ${others.map((d) => `vehicles/models/${d}/`).join(', ')}`);
  if (commits !== undefined) problems.push(...checkCommits(commits, t.id));
  for (const d of dirs) problems.push(...checkFolder(root, d, d === t.id ? b.fields : {}));
  return { applies: true, problems, dirs };
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const eventFile = arg('--event') || process.env.GITHUB_EVENT_PATH;
  if (!eventFile || !arg('--files')) throw new Error('usage: node tools/pr/check-vehicle-pr.mjs --event <event.json> --files <changed.txt> [--commits <log.txt>] [--root <repo>] [--models-out <file>]');
  const pr = JSON.parse(readFileSync(eventFile, 'utf8')).pull_request || {};
  const files = readFileSync(arg('--files'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  const commits = arg('--commits') ? readFileSync(arg('--commits'), 'utf8') : undefined;
  const root = resolve(arg('--root') || '.');
  const r = checkPullRequest({ title: pr.title, body: pr.body, files, commits, root });
  if (arg('--models-out')) writeFileSync(arg('--models-out'), r.dirs.map((d) => `vehicles/models/${d}\n`).join(''));
  if (!r.applies) { console.log('[vehicle-pr] not a vehicle-model pull request; nothing to check'); return; }
  if (r.problems.length) {
    for (const x of r.problems) console.error(`[vehicle-pr] FAIL ${x}`);
    console.error(`[vehicle-pr] ${r.problems.length} problem${r.problems.length === 1 ? '' : 's'}; see docs/real-vehicle-models.md`);
    process.exit(1);
  }
  console.log(`[vehicle-pr] ${r.dirs.join(', ')}: title, template fields, commits, folder and metadata pass`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) {
    console.error(`check-vehicle-pr: ${e.message}`);
    process.exit(1);
  }
}
