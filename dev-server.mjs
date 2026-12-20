// Lokálny server na skúšanie bez Netlify: node dev-server.mjs  ->  http://localhost:8888
// Dáta sú len v pamäti a po reštarte zmiznú.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { handle } from './lib/logic.mjs';

const m = new Map();
const store = {
  async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
  async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async set(k, v) { m.set(k, v instanceof ArrayBuffer ? v.slice(0) : v); },
  async delete(k) { m.delete(k); },
  async list({ prefix = '' } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
};
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const port = Number(process.env.PORT) || 8888;

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await handle(new Request(url, { method: req.method, headers: req.headers, body }), store);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    const data = await readFile(join(import.meta.dirname, 'public', file.replace(/\.\./g, '')));
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
}).listen(port, () => console.log(`Koštovka beží na http://localhost:${port}`));
