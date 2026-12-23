// Składa gotową wersję w dist/: kopia app/, numer wersji i suma kontrolna każdego pliku.
// Tę samą paczkę dostaje strona i apka na iPhone'a, która po sumach sprawdza pobraną aktualizację.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Czas ostatniego commita: rośnie z każdą publikacją i jest taki sam dla strony i apki. */
function commitTime() {
  try {
    return Number(execFileSync('git', ['show', '-s', '--format=%ct', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return Math.floor(Date.now() / 1000);
  }
}

const list = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/')).sort();

export function build(out, version = commitTime()) {
  rmSync(out, { recursive: true, force: true });
  cpSync(join(root, 'app'), out, { recursive: true });
  const sw = join(out, 'sw.js');
  const code = readFileSync(sw, 'utf8');
  const stamped = code.replace("'passa-dev'", `'passa-${version}'`);
  if (stamped === code) throw new Error('Nie znaleziono miejsca na numer wersji w sw.js');
  writeFileSync(sw, stamped);
  const files = Object.fromEntries(list(out).map((f) => [f, createHash('sha256').update(readFileSync(join(out, f))).digest('hex')]));
  writeFileSync(join(out, 'wersja.json'), JSON.stringify({ version, files }, null, 1));
  return { version, files };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = join(root, process.argv[2] || 'dist');
  const { version, files } = build(out);
  console.log(`Wersja ${version}, plików: ${Object.keys(files).length}, folder: ${out}`);
}
