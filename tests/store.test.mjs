// Focused regressions for session changes while browser requests/files are pending.
import { test } from 'node:test';
import assert from 'node:assert/strict';

let moduleId = 0;
const freshStore = () => import('../web/store.js?store-test=' + (++moduleId));
function install(t, values) {
  const previous = new Map(Object.keys(values).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k,v] of Object.entries(values)) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  t.after(() => { for (const [k, d] of previous) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]; });
}
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return { promise, resolve }; };
const jsonResponse = data => ({ json: async () => data });

test('an old auth failure cannot log out a newly authenticated user', async t => {
  const response = deferred(), sent = [];
  install(t, { LUFAI_API_URL: '/api', fetch: async (url, opts) => { sent.push(JSON.parse(opts.body)); return response.promise; } });
  const store = await freshStore(); store.state.token = 'old-session'; store.state.me = { username: 'old' };
  const pending = store.call('state');
  store.state.token = 'new-session'; store.state.me = { username: 'new' };
  response.resolve(jsonResponse({ ok: false, auth: true, error: 'expired old session' }));
  await assert.rejects(pending, /نشست/);
  assert.equal(sent[0].token, 'old-session');
  assert.equal(store.state.token, 'new-session'); assert.equal(store.state.me.username, 'new');
});

test('a file selected by the previous user is not uploaded after login changes during encoding', async t => {
  const encoding = deferred(), sent = [];
  let reader;
  install(t, { LUFAI_API_URL: '/api', fetch: async (url, opts) => { sent.push(JSON.parse(opts.body)); return jsonResponse({ ok: true, data: { id: 'unexpected' } }); },
    FileReader: class { readAsDataURL() { reader = this; encoding.resolve(); } } });
  const store = await freshStore(); store.state.token = 'old-session';
  const pending = store.upload({ name: 'private.pdf', size: 20, type: 'application/pdf' });
  await encoding.promise;
  store.state.token = 'new-session';
  reader.result = 'data:application/pdf;base64,JVBERi0='; reader.onload();
  await assert.rejects(pending, /نشست/);
  assert.equal(sent.length, 0, 'old file must not reach network under the new user');
});

test('an in-flight logout clears only the session that requested it', async t => {
  const response = deferred();
  install(t, { LUFAI_API_URL: '/api', fetch: async () => response.promise });
  const store = await freshStore(); store.state.token = 'old-session';
  const pending = store.logout();
  store.state.token = 'new-session'; store.state.me = { username: 'new' };
  response.resolve(jsonResponse({ ok: true }));
  await pending;
  assert.equal(store.state.token, 'new-session'); assert.equal(store.state.me.username, 'new');
});

test('a completed old mutation cannot return into the new session after a delayed refresh', async t => {
  const refreshStarted = deferred(), refreshResponse = deferred();
  install(t, { LUFAI_API_URL: '/api', fetch: async (url, opts) => {
    const req = JSON.parse(opts.body);
    if (req.action === 'recordCharge') return jsonResponse({ ok: true, data: { id: 'old-write', amount: 100 } });
    refreshStarted.resolve(); return refreshResponse.promise;
  } });
  const store = await freshStore(); store.state.token = 'old-session';
  const pending = store.mutate('recordCharge', { amount: 100 });
  await refreshStarted.promise;
  store.state.token = 'new-session'; store.state.me = { username: 'new' }; store.state.error = '';
  refreshResponse.resolve(jsonResponse({ ok: true, data: { me: { username: 'old' }, members: [], charges: [{ amount: 100 }] } }));
  await assert.rejects(pending, /نشست/);
  assert.equal(store.state.token, 'new-session'); assert.equal(store.state.me.username, 'new'); assert.equal(store.state.error, '');
});
