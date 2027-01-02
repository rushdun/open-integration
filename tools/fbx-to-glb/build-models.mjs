#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
//
// Builds every third-party model listed in vehicles/models/sources.json (or
// in <dir>/sources.json with --dir, such as aircraft/models):
// fetches each pack at the listed commit from its repository (only the
// folders its models and licence files are in, for a pack marked sparse), as
// an archive pinned by its sha256, or file by file from the Google Drive
// folder its author's page links to, each file pinned by its sha256,
// converts each model with convert.mjs,
// copies the pack's licence text next to the model, and writes
// vehicles/models/index.json and the credits table in CREDITS.md. A model
// listed with a sha256 is checked against it before it is converted, and its
// source file, address and sha256 are recorded in its sidecar.
//
//   node tools/fbx-to-glb/build-models.mjs [--dir <folder>] [--only <id>] [--cache <dir>] [--index-only]
//
// Needs git (or curl and unzip or tar for an archive) and Node.js; Blender
// (or BLENDER_PYTHON) only for FBX and OBJ models and --pose, as convert.mjs.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, licenseProblem, validateId, KINDS } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const DEFAULT_DIR = 'vehicles/models';

const GITHUB_REPO = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/;
const ARCHIVE_URL = /^https:\/\/[^\s?#]+\.(zip|tar\.gz|tgz)$/i;
const DRIVE_FOLDER = /^https:\/\/drive\.google\.com\/drive\/folders\/[\w-]{10,}$/;
const DRIVE_ID = /^[\w-]{20,}$/;
const safePath = (f) => typeof f === 'string' && f.length > 0 && !f.startsWith('/') && !f.split(/[\\/]/).includes('..');

/**
 * Checks the sources list; returns a list of problems. A pack comes either
 * from a GitHub repository at a full commit sha (download, commit), or from
 * an https .zip, .tar.gz or .tgz archive pinned by its sha256 (archive: { url,
 * sha256 }), or file by file from a public Google Drive folder that the
 * author's page links to (drive: { folder, files: { <path>: { id, sha256 } } },
 * every file a model or licence needs listed, each pinned by its sha256). A pack downloaded from a mirror rather than its author's own
 * repository names it in mirror (a sentence on who keeps the copy and how its
 * licence was checked); only CC0 packs may come from a mirror, since a CC BY
 * credit has to follow the author's own wording.
 */
export function checkSources(src) {
  const p = [];
  if (src.format !== 'drive-model-sources' || src.version !== 1) p.push('sources.json is not drive-model-sources version 1');
  for (const [name, pack] of Object.entries(src.packs || {})) {
    for (const k of ['title', 'author', 'sourcePage', 'license', 'licenseFiles', 'licenseStatement', 'attribution', 'checked']) {
      if (!pack[k] || (Array.isArray(pack[k]) && !pack[k].length)) p.push(`${name}: no ${k}`);
    }
    const lp = licenseProblem(pack.license);
    if (lp) p.push(`${name}: ${lp}`);
    if (pack.drive) {
      if (pack.download || pack.commit || pack.archive) p.push(`${name}: give one of drive, archive, or download and commit`);
      if (!DRIVE_FOLDER.test(pack.drive.folder || '')) p.push(`${name}: drive folder must be the https address of a Google Drive folder`);
      const files = Object.entries(pack.drive.files || {});
      if (!files.length) p.push(`${name}: drive lists no files`);
      for (const [path, v] of files) {
        if (!safePath(path)) p.push(`${name}: drive file ${path} is not a path inside the pack`);
        if (!DRIVE_ID.test(v?.id || '')) p.push(`${name}: drive file ${path} has no Google Drive file id`);
        if (!/^[0-9a-f]{64}$/.test(v?.sha256 || '')) p.push(`${name}: drive file ${path} needs a sha256 of 64 lower-case hex digits`);
      }
      for (const lf of pack.licenseFiles || []) if (!pack.drive.files?.[lf.file]) p.push(`${name}: licence file ${lf.file} is not listed in drive files`);
    } else if (pack.archive) {
      if (pack.download || pack.commit) p.push(`${name}: give either archive or download and commit, not both`);
      if (!ARCHIVE_URL.test(pack.archive.url || '')) p.push(`${name}: archive url must be an https address of a .zip, .tar.gz or .tgz file`);
      if (!/^[0-9a-f]{64}$/.test(pack.archive.sha256 || '')) p.push(`${name}: archive sha256 must be 64 lower-case hex digits`);
    } else {
      if (!pack.download) p.push(`${name}: no download`);
      if (!pack.commit) p.push(`${name}: no commit`);
      if (pack.commit && !/^[0-9a-f]{40}$/.test(pack.commit)) p.push(`${name}: commit must be a full sha`);
      if (pack.download && !GITHUB_REPO.test(pack.download)) p.push(`${name}: download must be a GitHub repository address`);
    }
    if (pack.sparse !== undefined && (typeof pack.sparse !== 'boolean' || pack.archive || pack.drive)) p.push(`${name}: sparse is true or false, for a repository download`);
    if (pack.mirror !== undefined) {
      if (typeof pack.mirror !== 'string' || pack.mirror.trim().length < 40) p.push(`${name}: mirror must say in a sentence who keeps the copy and how its licence was checked`);
      if (pack.license !== 'CC0-1.0') p.push(`${name}: only CC0-1.0 packs may come from a mirror`);
    }
    for (const f of pack.licenseFiles || []) if (!safePath(f.file)) p.push(`${name}: licence file ${f.file} is not a path inside the pack`);
    if (pack.licenseNote !== undefined && (typeof pack.licenseNote !== 'string' || pack.licenseNote.trim().length < 20)) p.push(`${name}: licenseNote must say in a sentence what else the source asks of users`);
  }
  const ids = new Set();
  for (const m of src.models || []) {
    try { validateId(m.id); } catch (e) { p.push(e.message); }
    if (ids.has(m.id)) p.push(`${m.id}: listed twice`);
    ids.add(m.id);
    if (!src.packs?.[m.pack]) p.push(`${m.id}: unknown pack ${m.pack}`);
    if (!KINDS[m.kind]) p.push(`${m.id}: unknown kind ${m.kind}`);
    if (!m.name || !m.file) p.push(`${m.id}: no name or file`);
    if (m.file && !safePath(m.file)) p.push(`${m.id}: file ${m.file} is not a path inside the pack`);
    if (m.licenseFiles !== undefined && !(Array.isArray(m.licenseFiles) && m.licenseFiles.every((f) => safePath(f.file)))) p.push(`${m.id}: licenseFiles must list paths inside the pack`);
    if (m.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(m.sha256)) p.push(`${m.id}: sha256 must be 64 lower-case hex digits`);
    const drive = src.packs?.[m.pack]?.drive;
    if (drive) for (const file of [m.file, ...(m.licenseFiles || []).map((x) => x.file)]) if (file && !drive.files?.[file]) p.push(`${m.id}: ${file} is not listed in the drive files of ${m.pack}`);
  }
  return p;
}

/** Folders to check out for a sparse pack: those of its models' files and of its licence files. */
export function sparsePaths(name, src) {
  const pack = src.packs[name];
  const files = [...pack.licenseFiles.map((f) => f.file)];
  for (const m of src.models || []) if (m.pack === name) files.push(m.file, ...(m.licenseFiles || []).map((f) => f.file));
  const out = new Set();
  for (const f of files) {
    const dir = posix.dirname(f);
    out.add(dir === '.' ? `/${f}` : `/${dir}/`);
  }
  return [...out].sort();
}

/**
 * The licence text kept with a model: whole files, or a section from a
 * heading; the pack's licence files, then the model's own (model.licenseFiles).
 */
export function licenseText(pack, read, model = {}) {
  const from = pack.drive ? `${pack.drive.folder} (the Google Drive folder linked from the source page; each file pinned by its sha256 in sources.json)`
    : pack.archive ? `${pack.archive.url} (sha256 ${pack.archive.sha256})` : `${pack.download} at commit ${pack.commit}`;
  const parts = [`${pack.title} by ${pack.author}`, `Source: ${pack.sourcePage}`, `Downloaded from: ${from}`,
    ...(pack.mirror ? [`Mirror: ${pack.mirror}`] : []),
    `Licence: ${pack.license}`, ...(pack.licenseNote ? [`Note: ${pack.licenseNote}`] : []),
    `Licence checked on ${pack.checked}. The source page states: "${pack.licenseStatement}"`, ''];
  for (const f of [...pack.licenseFiles, ...(model.licenseFiles || [])]) {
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

/** The address of one file of a GitHub pack at its pinned commit, or of a Google Drive pack's file. */
export function sourceFileUrl(pack, file) {
  if (pack.drive) return `https://drive.google.com/file/d/${pack.drive.files[file].id}/view`;
  const repoPath = pack.download.replace(/^https:\/\/github\.com\//, '');
  return `https://raw.githubusercontent.com/${repoPath}/${pack.commit}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

/** Comment markers around a folder's table in CREDITS.md: models for vehicles/models, <top folder>-models otherwise. */
export function creditMarkers(folder = DEFAULT_DIR) {
  const tag = folder === DEFAULT_DIR ? 'models' : `${folder.split('/')[0]}-models`;
  return [`<!-- ${tag}:start -->`, `<!-- ${tag}:end -->`];
}

/** The credits table for CREDITS.md. */
export function creditsTable(manifest, src, folder = DEFAULT_DIR) {
  const rows = ['| Kind | Model | Folder | Author | Source page | Licence | Credit |', '|---|---|---|---|---|---|---|'];
  for (const m of manifest.models) {
    const entry = (src.models || []).find((x) => x.id === m.id);
    const pack = entry ? src.packs[entry.pack] : null;
    const credit = m.creditRequired || m.license !== 'CC0-1.0' ? m.attribution : `CC0, no credit required; thanks to ${m.author}.`;
    rows.push(`| ${m.kind} | ${cell(m.name)} | ${folder}/${m.id} | ${cell(m.author)} | ${pack ? pack.sourcePage : m.sourcePage || 'own work'} | ${m.license} | ${cell(credit)} |`);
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

/** sha256 of a file, hex. */
export const sha256File = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * Downloads an archive pack with curl (which follows the https proxy
 * settings), checks its sha256 before anything reads it, and unpacks it into
 * a new folder. The download is data: nothing in it is run.
 */
export function fetchArchive(name, pack, cache, { runner = run } = {}) {
  const dir = join(cache, `${name}-${pack.archive.sha256.slice(0, 12)}`);
  if (existsSync(join(dir, '.complete'))) return dir;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'files'), { recursive: true });
  const zip = /\.zip$/i.test(pack.archive.url);
  const file = join(dir, zip ? 'pack.zip' : 'pack.tar.gz');
  runner('curl', ['-fsSL', '--proto', '=https', '-o', file, pack.archive.url]);
  const got = sha256File(file);
  if (got !== pack.archive.sha256) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`${name}: archive sha256 is ${got}, sources.json pins ${pack.archive.sha256}`);
  }
  if (zip) runner('unzip', ['-q', file, '-d', join(dir, 'files')]);
  else runner('tar', ['-xzf', file, '-C', join(dir, 'files')]);
  writeFileSync(join(dir, '.complete'), `${pack.archive.sha256}\n`);
  return dir;
}

/**
 * Downloads a Google Drive pack's listed files with curl into a new folder,
 * checking each file's sha256 before it is kept; a file that does not match
 * is deleted and stops the build. The files are data: nothing in them is run.
 */
export function fetchDrive(name, pack, cache, { runner = run } = {}) {
  const key = createHash('sha256').update(JSON.stringify(pack.drive.files)).digest('hex').slice(0, 12);
  const dir = join(cache, `${name}-${key}`);
  if (existsSync(join(dir, '.complete'))) return dir;
  rmSync(dir, { recursive: true, force: true });
  for (const [path, { id, sha256 }] of Object.entries(pack.drive.files)) {
    const file = join(dir, ...path.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    runner('curl', ['-fsSL', '--proto', '=https', '-o', file, `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`]);
    const got = sha256File(file);
    if (got !== sha256) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error(`${name}: ${path} has sha256 ${got}, sources.json pins ${sha256}`);
    }
  }
  writeFileSync(join(dir, '.complete'), `${key}\n`);
  return dir;
}

function fetchPack(name, pack, cache, src) {
  if (pack.drive) return fetchDrive(name, pack, cache);
  if (pack.archive) return join(fetchArchive(name, pack, cache), 'files');
  const dir = join(cache, `${name}-${pack.commit.slice(0, 12)}`);
  if (pack.sparse) {
    // only the folders the models and licence files are in, without the rest of a large repository
    const fresh = !existsSync(join(dir, '.git'));
    if (fresh) {
      mkdirSync(dir, { recursive: true });
      run('git', ['init', '-q', dir]);
      run('git', ['-C', dir, 'config', 'core.sparseCheckout', 'true']);
    }
    writeFileSync(join(dir, '.git', 'info', 'sparse-checkout'), `${sparsePaths(name, src).join('\n')}\n`);
    if (fresh) {
      run('git', ['-C', dir, 'fetch', '-q', '--depth', '1', '--filter=blob:none', pack.download, pack.commit]);
      run('git', ['-C', dir, 'checkout', '-q', 'FETCH_HEAD']);
    } else run('git', ['-C', dir, 'read-tree', '-mu', 'HEAD']);
    return dir;
  }
  if (existsSync(join(dir, '.git'))) return dir;
  mkdirSync(dir, { recursive: true });
  run('git', ['init', '-q', dir]);
  run('git', ['-C', dir, 'fetch', '-q', '--depth', '1', pack.download, pack.commit]);
  run('git', ['-C', dir, 'checkout', '-q', 'FETCH_HEAD']);
  return dir;
}

function writeIndex(src, folder) {
  const modelsDir = join(repo, folder);
  const sidecars = readdirSync(modelsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(modelsDir, d.name, `${d.name}.json`)))
    .map((d) => JSON.parse(readFileSync(join(modelsDir, d.name, `${d.name}.json`), 'utf8')))
    .filter((s) => s.kind);
  const manifest = buildManifest(sidecars);
  writeFileSync(join(modelsDir, 'index.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  const credits = join(repo, 'CREDITS.md');
  writeFileSync(credits, replaceBetween(readFileSync(credits, 'utf8'), ...creditMarkers(folder), creditsTable(manifest, src, folder)));
  console.log(`[build-models] wrote ${folder}/index.json (${manifest.models.length} models) and the CREDITS.md table`);
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const only = arg('--only');
  const cache = resolve(arg('--cache') || join(tmpdir(), 'drive-assets-sources'));
  const folder = posix.normalize((arg('--dir') || DEFAULT_DIR).replace(/\\/g, '/')).replace(/\/$/, '');
  if (!safePath(folder)) throw new Error(`--dir ${folder} must be a folder inside the repository`);
  const modelsDir = join(repo, folder);
  const src = JSON.parse(readFileSync(join(modelsDir, 'sources.json'), 'utf8'));
  const problems = checkSources(src);
  if (problems.length) throw new Error(problems.join('\n'));
  if (!argv.includes('--index-only')) {
    for (const m of src.models) {
      if (only && m.id !== only) continue;
      const pack = src.packs[m.pack];
      const dir = fetchPack(m.pack, pack, cache, src);
      const out = join(modelsDir, m.id);
      mkdirSync(out, { recursive: true });
      const sha = sha256File(join(dir, m.file));
      const pinned = m.sha256 || pack.drive?.files[m.file].sha256;
      if (m.sha256 && sha !== m.sha256) throw new Error(`${m.id}: ${m.file} has sha256 ${sha}, sources.json pins ${m.sha256}`);
      writeFileSync(join(out, 'LICENSE-source.txt'), licenseText(pack, (f) => readFileSync(join(dir, f), 'utf8'), m));
      run(process.execPath, [join(here, 'convert.mjs'), m.id, join(dir, m.file), '--out', modelsDir, '--kind', m.kind, '--name', m.name,
        '--license', pack.license, '--author', pack.author, '--source-page', pack.sourcePage, '--attribution', pack.attribution,
        '--checked', pack.checked, ...(pack.licenseNote ? ['--license-note', pack.licenseNote] : []), ...(m.options || [])], { cwd: repo });
      if (pinned) {
        const sidecarFile = join(out, `${m.id}.json`);
        const side = JSON.parse(readFileSync(sidecarFile, 'utf8'));
        side.sourceFile = { path: m.file, ...(pack.archive ? {} : { url: sourceFileUrl(pack, m.file) }), sha256: sha };
        writeFileSync(sidecarFile, `${JSON.stringify(side, null, 1)}\n`);
      }
    }
  }
  writeIndex(src, folder);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) {
    console.error(`build-models: ${e.message}`);
    process.exit(1);
  }
}
