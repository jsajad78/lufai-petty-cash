// Self-hosted front door for petty.lufai.ir.
// - Serves the one-file page (server/public/index.html, built by `npm run build`) and /vendor (font, Excel library).
// - Forwards POST /api to the Apps Script web app (doPost). Data stays in Google Sheets / Drive; the DeepSeek key stays
//   in Script Properties. Page assets and app data use this front door; browser speech recognition may use its own service.
// Env: APPS_SCRIPT_URL (required, the .../exec URL), PORT (default 8080).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const UPSTREAM = process.env.APPS_SCRIPT_URL || '';
const PORT = Number(process.env.PORT || 8080);
const MAX_BODY = 15 * 1024 * 1024;     // uploads are ≤ 8 MB before base64
const TIMEOUT_MS = 120_000;            // the agent may take a while; Apps Script itself stops at 6 min
const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url));
const VENDOR = fileURLToPath(new URL('./vendor/', import.meta.url));

if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(UPSTREAM)) {
  console.error('APPS_SCRIPT_URL must be the Apps Script web app URL: https://script.google.com/macros/s/<id>/exec');
  if (!process.env.ALLOW_ANY_UPSTREAM) process.exit(1);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
};
const send = (res, status, body, headers = {}) => { res.writeHead(status, { ...SECURITY, ...headers }); res.end(body); };
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });

async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}

async function forward(body) {
  // Apps Script answers doPost with a 302 to googleusercontent.com; fetch follows it (as GET), which is what Google expects.
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(UPSTREAM, { method: 'POST', body, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: ctrl.signal });
    const text = await r.text();
    try { return JSON.parse(text); } catch { return { ok: false, error: 'پاسخ نامعتبر از سرور گوگل. انتشار (Deploy) اپ اسکریپت را بررسی کنید.' }; }
  } finally { clearTimeout(t); }
}

async function serveFile(res, base, rel, cache) {
  const path = normalize(join(base, rel));
  if (!path.startsWith(base)) return send(res, 404, '');
  try { send(res, 200, await readFile(path), { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Cache-Control': cache }); }
  catch { send(res, 404, ''); }
}

export function createApp() {
  return createServer(async (req, res) => {
    const url = (req.url || '/').split('?')[0];
    try {
      if (url === '/healthz') return json(res, 200, { ok: true });
      if (url === '/api') {
        if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' });
        const body = await readBody(req);
        let parsed; try { parsed = JSON.parse(body); } catch { return json(res, 400, { ok: false, error: 'درخواست نامعتبر' }); }
        if (!parsed || typeof parsed.action !== 'string') return json(res, 400, { ok: false, error: 'درخواست نامعتبر' });
        return json(res, 200, await forward(JSON.stringify({ action: parsed.action, payload: parsed.payload ?? {}, token: parsed.token ?? null })));
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '');
      if (url.startsWith('/vendor/')) return serveFile(res, VENDOR, decodeURIComponent(url.slice(8)), 'public, max-age=604800');
      // Single-page app: every other path gets the page.
      return serveFile(res, PUBLIC, 'index.html', 'no-cache');
    } catch (e) {
      if (e.status === 413) return json(res, 413, { ok: false, error: 'حجم درخواست زیاد است.' });
      console.error(new Date().toISOString(), url, e.name === 'AbortError' ? 'upstream timeout' : e.message);
      return json(res, 502, { ok: false, error: e.name === 'AbortError' ? 'پاسخ سرور گوگل طول کشید؛ دوباره تلاش کنید.' : 'ارتباط با سرور گوگل برقرار نشد.' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createApp().listen(PORT, () => console.log(`petty-cash front: :${PORT} → ${UPSTREAM}`));
}
