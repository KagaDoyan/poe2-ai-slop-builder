// Local only: serves the app and reads/writes builds/<profile>/<tree>.json.   node server.mjs
import http from 'node:http';
import { readFile, writeFile, rename, readdir, mkdir, rmdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { SLUG } from './logic.mjs';

const ROOT = import.meta.dirname, PORT = Number(process.env.PORT) || 4870, BUILDS = process.env.BUILDS_DIR || path.join(ROOT, 'builds');
const TYPES = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp' };
const PUBLIC = /^\/(index\.html|logic\.mjs|tree\/data\.json|tree\/assets\/[\w-]+\.(json|webp))$/;
const version = s => createHash('sha1').update(s).digest('hex');
const send = (res, code, body, headers = {}) => { res.writeHead(code, { 'Cache-Control': 'no-cache', ...headers }); res.end(body); };
const read = f => readFile(f, 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw e; });

async function list() {
  const out = [];
  for (const dir of await readdir(BUILDS, { withFileTypes: true })) {
    if (!dir.isDirectory() || !SLUG.test(dir.name.normalize('NFC'))) continue; // also skips .trash
    const trees = [];
    for (const f of await readdir(path.join(BUILDS, dir.name))) {
      const id = f.slice(0, -5); if (!f.endsWith('.json') || !SLUG.test(id.normalize('NFC'))) continue;
      let name = id; try { name = JSON.parse(await read(path.join(BUILDS, dir.name, f))).name || id; } catch { /* unreadable file: show its id */ }
      trees.push({ id, name: String(name) });
    }
    if (trees.length) out.push({ profile: dir.name, trees: trees.sort((a, b) => a.name.localeCompare(b.name)) });
  }
  return out.sort((a, b) => a.profile.localeCompare(b.profile));
}

async function handle(req, res) {
  // Refuse other hostnames so a website cannot reach this server through DNS rebinding.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return send(res, 403, 'forbidden');
  const url = new URL(req.url, 'http://localhost').pathname, json = { 'Content-Type': 'application/json' };
  if (url === '/builds' && req.method === 'GET') return send(res, 200, JSON.stringify(await list()), json);
  if (url.startsWith('/builds/')) {
    let parts; try { parts = url.slice(8).split('/').map(decodeURIComponent); } catch { return send(res, 400, 'bad name'); }
    if (parts.length !== 2 || !parts.every(p => SLUG.test(p))) return send(res, 400, 'bad name');
    const [profile, tree] = parts, dir = path.join(BUILDS, profile), file = path.join(dir, tree + '.json'), current = await read(file);
    if (req.method === 'GET') return current === null ? send(res, 404, 'not found') : send(res, 200, current, { ...json, ETag: version(current) });
    if (req.method === 'DELETE') { // moved, never erased
      if (current === null) return send(res, 404, 'not found');
      if (req.headers['if-match'] !== version(current)) return send(res, 409, 'changed on disk');
      await mkdir(path.join(BUILDS, '.trash'), { recursive: true });
      await rename(file, path.join(BUILDS, '.trash', `${Date.now()}--${profile}--${tree}.json`));
      await rmdir(dir).catch(() => {}); // only succeeds when the profile is empty
      return send(res, 200, '');
    }
    if (req.method !== 'PUT') return send(res, 405, 'method not allowed');
    // Not a CORS-simple type, so other sites cannot send it without a preflight, which we never grant.
    if (req.headers['content-type'] !== 'application/json') return send(res, 415, 'json only');
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) if ((body += chunk).length > 1e6) return send(res, 413, 'too large', { Connection: 'close' });
    try { body = JSON.stringify(JSON.parse(body), null, 2) + '\n'; } catch { return send(res, 400, 'bad json'); }
    // If-Match is the version the page last saw ("new" = must not exist yet).
    if (req.headers['if-match'] !== (current === null ? 'new' : version(current))) return send(res, 409, 'changed on disk');
    await mkdir(dir, { recursive: true });
    await writeFile(file + '.tmp', body); await rename(file + '.tmp', file);
    return send(res, 200, '', { ETag: version(body) });
  }
  const page = url === '/' ? '/index.html' : url;
  if (req.method !== 'GET' || !PUBLIC.test(page)) return send(res, 404, 'not found');
  send(res, 200, await readFile(path.join(ROOT, page)), { 'Content-Type': TYPES[path.extname(page)] });
}
http.createServer((req, res) => handle(req, res).catch(e => { console.error(e); if (!res.headersSent) send(res, 500, 'error'); }))
  .on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log(`Port ${PORT} is in use, so the planner is probably already running. Open http://localhost:${PORT}`);
  })
  .listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
