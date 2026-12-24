// SPDX-License-Identifier: AGPL-3.0-or-later
// Fetches the openly licensed textures listed in sources.json, resizes them with ImageMagick and writes
// an index (index.json) beside them with each file's source, licence, credit, size and SHA-256.
// Runs in GitHub Actions (fetch-open-assets.yml); a source that fails is reported and skipped, and the
// files it gave before stay as they are.
//   node tools/open-assets/fetch.mjs [--root .] [--only <dir>]

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const root = arg('--root', join(here, '..', '..'));
const only = arg('--only', null);
/** Size and JPEG quality per map: colour at full 1K, normal and roughness at 512 (they are tiled and seen at an angle). */
export const MAP_SIZE = Object.freeze({ color: [null, 80], normal: ['512x512', 86], roughness: ['512x512', 78] });
const UA = 'rushdun-open-integration asset builder';

/** The files of one Poly Haven texture at a resolution: {map: url} for the asked maps, from its files API. */
export function polyHavenFiles(api, res, maps) {
  const out = {};
  for (const [key, name] of Object.entries(maps)) {
    const u = api?.[key]?.[res]?.jpg?.url || api?.[key]?.[res]?.png?.url;
    if (u) out[name] = u;
  }
  return out;
}

/** Index entry for one written file. */
export function entry(file, buf, src) {
  return { file, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), ...src };
}

async function get(url, json = false) {
  for (let a = 1; a <= 3; a++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return json ? r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) { if (a === 3) throw new Error(`${url}: ${e.message}`); await new Promise((ok) => setTimeout(ok, 4000 * a)); }
  }
}

function resize(buf, size, png, quality = 84) {
  const tin = join(tmpdir(), `oa-in-${process.pid}`), tout = join(tmpdir(), `oa-out-${process.pid}.${png ? 'png' : 'jpg'}`);
  writeFileSync(tin, buf);
  const args = [tin, '-strip', ...(size ? ['-resize', `${size}!`] : []), ...(png ? [] : ['-interlace', 'Plane', '-quality', String(quality)]), tout];
  execFileSync('convert', args);
  return readFileSync(tout);
}

async function main() {
  const S = JSON.parse(readFileSync(join(here, 'sources.json'), 'utf8'));
  const failed = [], indexes = new Map();
  for (const g of S.groups) {
    if (only && g.dir !== only) continue;
    const dir = join(root, g.dir); mkdirSync(dir, { recursive: true });
    const idxPath = join(dir, 'index.json');
    if (!indexes.has(idxPath)) indexes.set(idxPath, existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, 'utf8')) : { files: [] });
    const idx = indexes.get(idxPath);
    const put = (file, buf, src) => { writeFileSync(join(dir, file), buf); idx.files = idx.files.filter((f) => f.file !== file).concat(entry(file, buf, src)); console.log(`${g.dir}/${file} ${buf.length} bytes`); };
    const base = { provider: g.provider, licence: g.licence, credit: g.credit };
    for (const it of g.items) {
      try {
        if (g.polyhaven) {
          const files = polyHavenFiles(await get(`https://api.polyhaven.com/files/${it.id}`, true), g.polyhaven.res, g.polyhaven.maps);
          if (!Object.keys(files).length) throw new Error(`${it.id}: no ${g.polyhaven.res} maps`);
          for (const [map, url] of Object.entries(files)) {
            const buf = await get(url);
            const [size, q] = MAP_SIZE[map] || [null, 82];
            put(`${it.id}_${map}.jpg`, resize(buf, size, false, q), { ...base, page: it.page, source: url, use: it.use, metres: it.metres });
          }
        } else {
          const png = Boolean(it.png), buf = resize(await get(it.url), it.resize || g.resize, png);
          put(`${it.id}.${png ? 'png' : 'jpg'}`, buf, { ...base, page: g.page, source: it.url });
        }
      } catch (e) { failed.push(`${g.dir}/${it.id}: ${e.message}`); console.error(`skipped ${g.dir}/${it.id}: ${e.message}`); }
    }
  }
  for (const [p, idx] of indexes) { idx.files.sort((a, b) => a.file.localeCompare(b.file)); writeFileSync(p, JSON.stringify(idx, null, 1) + '\n'); }
  if (failed.length) console.log(`::warning title=Open assets::${failed.length} source(s) skipped: ${failed.join('; ').slice(0, 900)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e); process.exit(1); });
