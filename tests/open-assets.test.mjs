// SPDX-License-Identifier: AGPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { polyHavenFiles, entry } from '../tools/open-assets/fetch.mjs';

const S = JSON.parse(readFileSync(new URL('../tools/open-assets/sources.json', import.meta.url), 'utf8'));
const credits = readFileSync(new URL('../CREDITS.md', import.meta.url), 'utf8');

test('every open texture source names its page, an allowed licence and its credit, and CREDITS.md credits it', () => {
  // @verifies AST-26
  const allowed = /^(CC0-1\.0|CC-BY-4\.0|NASA media .*|US government work.*)$/;
  for (const g of S.groups) {
    assert.match(g.licence, allowed, g.provider);
    assert.ok(g.credit && g.page.startsWith('https://') && g.dir.startsWith('textures/'), g.provider);
    assert.ok(credits.includes(g.provider), `CREDITS.md names ${g.provider}`);
    for (const it of g.items) assert.ok(it.id && (it.url ? it.url.startsWith('https://') : g.polyhaven), `${g.provider} ${it.id}`);
  }
});

test('Poly Haven maps come from its files API at the asked resolution; index entries carry size and SHA-256', () => {
  // @verifies AST-26
  const api = { Diffuse: { '1k': { jpg: { url: 'https://dl.polyhaven.org/a_diff_1k.jpg' } }, '2k': { jpg: { url: 'x' } } }, nor_gl: { '1k': { png: { url: 'https://dl.polyhaven.org/a_nor_gl_1k.png' } } } };
  assert.deepEqual(polyHavenFiles(api, '1k', { Diffuse: 'color', nor_gl: 'normal', Rough: 'roughness' }), { color: 'https://dl.polyhaven.org/a_diff_1k.jpg', normal: 'https://dl.polyhaven.org/a_nor_gl_1k.png' });
  const e = entry('a.jpg', Buffer.from('abc'), { licence: 'CC0-1.0' });
  assert.equal(e.bytes, 3); assert.equal(e.sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'); assert.equal(e.licence, 'CC0-1.0');
});
