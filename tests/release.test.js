import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../tools/build.mjs';
import { CAMERA, HEALTH, source } from '../tools/altstore.mjs';
import { mergeExtra, upgrade } from '../app/js/store.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('paczka: numer wersji i zgodne sumy kontrolne', () => {
  const dir = mkdtempSync(join(tmpdir(), 'passa-'));
  try {
    const { files } = build(join(dir, 'dist'), 1234567890);
    const manifest = JSON.parse(readFileSync(join(dir, 'dist', 'wersja.json'), 'utf8'));
    assert.equal(manifest.version, 1234567890);
    assert.match(readFileSync(join(dir, 'dist', 'sw.js'), 'utf8'), /'passa-1234567890'/);
    assert.ok(files['index.html'] && files['js/app.js'] && files['icons/icon-512.png']);
    for (const [f, sum] of Object.entries(manifest.files)) {
      assert.match(f, /^[A-Za-z0-9._\/-]+$/);
      assert.equal(createHash('sha256').update(readFileSync(join(dir, 'dist', f))).digest('hex'), sum);
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('tryb offline obejmuje wszystkie moduły', () => {
  const listed = [...read('app/sw.js').matchAll(/'(js\/[^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(listed, readdirSync(new URL('../app/js/', import.meta.url)).map((f) => `js/${f}`).sort());
});

test('opis dla AltStore zgadza się z apką', () => {
  const app = source({ repo: 'ktos/passa', version: '0.1.7', build: '7', size: 10, tag: 'iphone-7', date: 'x' }).apps[0];
  const project = read('ios/project.yml');
  assert.match(project, new RegExp(`PRODUCT_BUNDLE_IDENTIFIER: ${app.bundleIdentifier}\\n`));
  assert.ok(project.includes(`NSCameraUsageDescription: ${CAMERA}`));
  assert.ok(project.includes(`NSHealthShareUsageDescription: ${HEALTH}`));
  assert.equal(app.versions[0].downloadURL, 'https://github.com/ktos/passa/releases/download/iphone-7/Passa.ipa');
});

test('plik z dodatkiem dokłada dane i niczego nie kasuje', () => {
  const db = upgrade({ v: 1, settings: { dayEnd: 3, hintClosed: false }, habits: [], tasks: [] });
  const s = (id, date) => ({ id, date, name: 'A', start: 1, end: 2, sets: [] });
  db.sessions = [s('b', '2026-12-10')];
  const plan = [{ id: 'd', name: 'A', weekdays: [1], exercises: [] }];
  const out = mergeExtra(db, { passa: 'dodatek', plan, sessions: [s('a', '2026-12-01'), s('b', '2026-12-10')], targets: { mode: 'own', kcal: 2000, p: 100, f: 60, c: 200 } });
  assert.deepEqual(out.sessions.map((x) => x.id), ['a', 'b']);
  assert.equal(out.plan[0].id, 'd');
  assert.equal(out.targets.kcal, 2000);
  assert.equal(mergeExtra({ ...db, profile: { sex: 'm', age: 20, height: 180, goal: 'masa', life: 'ruch' } }, { passa: 'dodatek', targets: out.targets }).targets.mode, 'auto');
  assert.equal(mergeExtra(db, { passa: 'dodatek', plan: [{ id: '<b>' }] }), null);
  assert.equal(mergeExtra(db, { v: 1 }), null);
});
