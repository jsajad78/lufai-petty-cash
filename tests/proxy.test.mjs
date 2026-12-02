// The self-hosted front door (server/server.mjs) against a fake Apps Script that behaves like Google:
// POST /exec → 302 → GET returns JSON. The fake runs the real Code.gs on the in-memory runtime.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { createRuntime } from './gas-mock.mjs';
import { existsSync } from 'node:fs';

test('server forwards /api through the Apps Script redirect and serves a self-contained page', async () => {
  const rt = createRuntime(); rt.setup();
  const pending = new Map(); let n = 0;
  const google = createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/macros/s/TEST/exec') {
      let body = ''; for await (const c of req) body += c;
      const { action, payload, token } = JSON.parse(body);
      const id = String(++n); pending.set(id, rt.api(action, payload, token));
      res.writeHead(302, { Location: `/echo?id=${id}` }); return res.end();
    }
    if (req.method === 'GET' && req.url.startsWith('/echo?id=')) {
      const id = req.url.split('=')[1];
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(pending.get(id)));
    }
    res.writeHead(404); res.end();
  }).listen(0);
  await new Promise(r => google.once('listening', r));
  process.env.APPS_SCRIPT_URL = `http://127.0.0.1:${google.address().port}/macros/s/TEST/exec`;
  process.env.ALLOW_ANY_UPSTREAM = '1';
  const { createApp } = await import('../server/server.mjs');
  const app = createApp().listen(0); await new Promise(r => app.once('listening', r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const api = body => fetch(base + '/api', { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
  try {
    const initial = rt.sheetRows('رمزهای اولیه').find(r => r[0] === 'admin')[3];
    const login = await api({ action: 'login', payload: { username: 'admin', password: initial } });
    assert.equal(login.ok, true, login.error);
    const st = await api({ action: 'state', payload: {}, token: login.data.token });
    assert.equal(st.ok, true); assert.equal(st.data.me.username, 'admin');
    assert.equal((await api({ action: 'login', payload: { username: 'admin', password: 'wrong' } })).ok, false);
    assert.equal((await fetch(base + '/api')).status, 405);
    assert.equal((await fetch(base + '/api', { method: 'POST', body: 'x' })).status, 400);
    const raw = path => new Promise((ok, bad) => request({ host: '127.0.0.1', port: app.address().port, path }, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => ok({ status: r.statusCode, body: b })); }).on('error', bad).end());
    for (const p of ['/vendor/../server.mjs', '/vendor/%2e%2e/server.mjs', '/vendor/..%2fserver.mjs']) assert.doesNotMatch((await raw(p)).body, /createServer/, p);
    const font = await raw('/vendor/vazirmatn.css');
    if (existsSync(new URL('../server/vendor/vazirmatn.css', import.meta.url))) {
      assert.equal(font.status, 200); assert.match(font.body, /@font-face/);
    } else assert.equal(font.status, 404, 'missing local vendor assets must not return the application page');
    assert.doesNotMatch(await fetch(base + '/vendor/../server.mjs').then(r => r.text()), /createServer/);
    const page = await fetch(base + '/anything').then(r => r.text());
    assert.match(page, /LUFAI_API_URL = '\/api'/);
    assert.doesNotMatch(page, /googleapis|cdnjs/);
    assert.equal((await fetch(base + '/healthz').then(r => r.json())).ok, true);
  } finally { app.close(); google.close(); }
});
