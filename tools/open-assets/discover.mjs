// SPDX-License-Identifier: AGPL-3.0-or-later
// Prints what a model page offers for download, so that a source can be pinned in sources.json: for each
// address, the HTTP status, type and size, the first part of a JSON answer, and the links in an HTML page
// that point to model files (.glb, .gltf, .obj, .zip) or Smithsonian 3D packages. Reads only.
//   node tools/open-assets/discover.mjs <url> [<url> ...]

import { fileURLToPath } from 'node:url';

/** Model file links and Smithsonian package ids found in a page's text. */
export function modelLinks(text) {
  const out = new Set();
  for (const m of text.matchAll(/https?:\/\/[^"'\s<>()]+?\.(?:glb|gltf|obj|zip)(?:\?[^"'\s<>()]*)?/gi)) out.add(m[0]);
  for (const m of text.matchAll(/3d_package:[0-9a-f-]{36}/gi)) out.add(m[0]);
  for (const m of text.matchAll(/"[^"\s]*\/api\/model\/\d+"/g)) out.add(m[0].slice(1, -1));
  return [...out];
}

async function main(urls) {
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'rushdun-open-integration asset finder' }, signal: AbortSignal.timeout(45000) });
      const type = r.headers.get('content-type') || '', len = r.headers.get('content-length') || '?';
      console.log(`== ${u}\n   ${r.status} ${type} ${len} bytes ${r.headers.get('content-disposition') || ''}`);
      if (/json|text|html|xml/.test(type)) {
        const t = await r.text();
        if (/json/.test(type)) console.log(`   ${t.slice(0, 1500).replace(/\s+/g, ' ')}`);
        for (const l of modelLinks(t).slice(0, 40)) console.log(`   link ${l}`);
        for (const m of t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').matchAll(/.{0,160}(?:licen[cs]e|Creative Commons|CC0|CC-BY|CC BY|Attribution|public domain).{0,160}/gi)) console.log(`   text ${m[0]}`);
      } else await r.body?.cancel();
    } catch (e) { console.log(`== ${u}\n   failed: ${e.message}`); }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
