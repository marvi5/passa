// Podgląd lokalny: npm start
//   http://localhost:5173          – sama Passa
//   http://localhost:5173/telefon  – Passa w ramce iPhone'a, z ekranem blokady i uwagami do wyglądu
import { createServer } from 'node:http';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = (path) => fileURLToPath(new URL(path, import.meta.url));
const app = dir('../app/');
const phone = dir('./telefon/');
const notes = dir('../prywatne/uwagi.json');
const port = Number(process.env.PORT) || 5173;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json',
};

function inside(root, path) {
  const file = normalize(join(root, path));
  if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error('poza folderem');
  return file;
}
const newest = (root) =>
  Math.max(...readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => statSync(join(e.parentPath, e.name)).mtimeMs));
const readNotes = () => {
  try {
    return JSON.parse(readFileSync(notes, 'utf8'));
  } catch {
    return [];
  }
};
const json = (res, data, status = 200) =>
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(data));

async function saveNotes(req, res) {
  // Zapis tylko z tej strony, żeby inna karta przeglądarki nie mogła tu nic wpisać.
  if (req.headers.origin !== `http://${req.headers.host}`) return json(res, { error: 'obcy adres' }, 403);
  let body = '';
  for await (const part of req) {
    body += part;
    if (body.length > 200000) return json(res, { error: 'za dużo' }, 413);
  }
  const list = JSON.parse(body);
  if (!Array.isArray(list)) return json(res, { error: 'zły kształt' }, 400);
  mkdirSync(dirname(notes), { recursive: true });
  writeFileSync(notes, JSON.stringify(list, null, 1));
  return json(res, { ok: true });
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let path = decodeURIComponent(url.pathname);
    if (path === '/telefon/uwagi') return req.method === 'POST' ? await saveNotes(req, res) : json(res, readNotes());
    if (path === '/telefon/zmiany') return json(res, { app: newest(app) });
    let file;
    if (path === '/telefon' || path === '/telefon/') file = join(phone, 'index.html');
    else if (path === '/telefon/dzwonek.wav') file = dir('../ios/App/dzwonek.wav');
    else if (path.startsWith('/telefon/')) file = inside(phone, path.slice(9));
    else {
      if (path.endsWith('/')) path += 'index.html';
      file = inside(app, path);
    }
    let body = await readFile(file);
    // W ramce telefonu Passa dostaje udawane funkcje iPhone'a.
    if (path === '/index.html' && url.searchParams.has('telefon')) {
      body = body.toString('utf8').replace('<link rel="manifest"', '<script src="/telefon/most.js"></script>\n<link rel="manifest"');
    }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Nie ma takiego pliku');
  }
}).listen(port, '127.0.0.1', () => console.log(`Passa: http://localhost:${port}  Telefon: http://localhost:${port}/telefon`));
