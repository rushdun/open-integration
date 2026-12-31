// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Hashim Abdul
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cat = JSON.parse(readFileSync(join(root, 'apps', 'index.json'), 'utf8'));
const PERMS = ['vehicle', 'media', 'route', 'location'];

test('every centre-screen app has a valid entry, known permissions and its files here', () => {
  // @verifies AST-27
  assert.equal(cat.format, 'rushdun-ivi-apps');
  const ids = new Set();
  for (const a of cat.apps) {
    assert.match(a.id, /^[a-z0-9][a-z0-9-]{1,39}$/, a.id);
    assert.ok(!ids.has(a.id), `${a.id} used twice`); ids.add(a.id);
    assert.ok(a.name && a.name.length <= 40, a.id);
    for (const p of a.permissions) assert.ok(PERMS.includes(p), `${a.id}: ${p}`);
    for (const f of [a.entry, a.icon].filter(Boolean)) {
      if (/^https:\/\//.test(f)) continue;
      assert.ok(!/^[a-z]+:/i.test(f) && !f.includes('..'), `${a.id}: ${f} must be https or a path beside the catalogue`);
      assert.ok(existsSync(join(root, 'apps', f)), `${a.id}: ${f} is missing`);
    }
  }
});

test('apps kept here load the helper and never reach for the parent page', () => {
  // @verifies AST-27
  for (const a of cat.apps.filter((x) => !/^https:/.test(x.entry))) {
    const html = readFileSync(join(root, 'apps', a.entry), 'utf8');
    assert.ok(!/parent\.document|top\.document|window\.top\.location|localStorage|document\.cookie/.test(html), a.id);
    assert.ok(/SPDX-License-Identifier/.test(html), `${a.id} names its licence`);
  }
});
