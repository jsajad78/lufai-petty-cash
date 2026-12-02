// Data layer: every read and write goes to the Apps Script server (google.script.run inside the
// Apps Script web app, or POST to API_URL when the page is hosted elsewhere). The server enforces
// roles and the Rule Engine; the page keeps a cached copy of what this user is allowed to see.
import { DEFAULT_SETTINGS, DEFAULT_CATEGORIES } from './rules.js';

export const state = {
  ready: false, error: '', token: null, me: null, ai: false, today: '',
  settings: { ...DEFAULT_SETTINGS }, categories: DEFAULT_CATEGORIES.map(c => ({ ...c, active: true })),
  coa: [], details: [], members: [], expenses: [], charges: [], covers: [],
  openings: [], settlements: [], historicalLedger: [], importBatches: [], trash: [],
  chatLog: [],
};
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
const emit = () => listeners.forEach(fn => fn());

const TOKEN_KEY = 'lufai-petty-token';
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { } } };

function transport(action, payload, token) {
  const gs = globalThis.google?.script?.run;
  if (gs) return new Promise((res, rej) => gs.withSuccessHandler(res).withFailureHandler(e => rej(new Error(e?.message || 'خطای ارتباط با سرور'))).api(action, payload, token));
  const url = globalThis.LUFAI_API_URL;
  if (!url) return Promise.reject(new Error('آدرس سرور تنظیم نشده است.'));
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, payload, token }) }).then(r => r.json());
}

export async function call(action, payload = {}) {
  const token = state.token;
  const res = await transport(action, payload, token);
  if (state.token !== token) throw new Error('نشست تغییر کرده است؛ پاسخ نشست قبلی کنار گذاشته شد.');
  if (res?.auth) { logoutLocal(); throw new Error(res.error); }
  if (!res?.ok) { const e = new Error(res?.error || 'خطای سرور'); e.serverResponse = true; e.uncertain = Boolean(res?.pending); throw e; }
  return res.data;
}

export async function refresh() {
  const token = state.token;
  const data = await call('state');
  if (state.token !== token) return;
  data.members = (data.members || []).map(m => ({ ...m, id: m.username }));
  data.me = { ...data.me, id: data.me.username };
  Object.assign(state, data, { ready: true, error: '' });
  emit();
}
// After a write, reload the visible data (server is the source of truth).
const pendingRequests = new Map(), inflight = new Map();
const newRequestId = () => globalThis.crypto?.randomUUID?.() || 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2);
export function mutate(action, payload = {}) {
  const token = state.token;
  const key = state.token + ':' + action + ':' + JSON.stringify(payload);
  if (inflight.has(key)) return inflight.get(key);
  const requestId = payload.requestId || pendingRequests.get(key) || newRequestId();
  pendingRequests.set(key, requestId);
  const promise = (async () => {
    try {
      const out = await call(action, { ...payload, requestId });
      pendingRequests.delete(key);
      await refresh().catch(() => { if (state.token === token) { state.error = 'ثبت انجام شد؛ برای دریافت تازه‌ترین اطلاعات دوباره صفحه را باز کنید.'; emit(); } });
      if (state.token !== token) throw new Error('نشست تغییر کرده است؛ پاسخ ثبت قبلی نمایش داده نمی‌شود.');
      return out;
    } catch (e) {
      // Transport failures are ambiguous; retrying the same payload reuses its durable id.
      if (e.serverResponse && !e.uncertain) pendingRequests.delete(key);
      throw e;
    } finally { if (inflight.get(key) === promise) inflight.delete(key); }
  })();
  inflight.set(key, promise); return promise;
}

export async function login(username, password) {
  const res = await transport('login', { username, password });
  if (!res?.ok) throw new Error(res?.error || 'ورود انجام نشد.');
  state.token = res.data.token; store.set(TOKEN_KEY, state.token);
  await refresh();
  startPolling();
}
export function logoutLocal() {
  for (const value of fileCache.values()) if (typeof value === 'string') URL.revokeObjectURL(value);
  fileCache.clear(); pendingRequests.clear(); inflight.clear();
  Object.assign(state, { token:null, me:null, ready:false, ai:false, error:'', settings:{...DEFAULT_SETTINGS}, categories:[], coa:[], details:[], members:[], expenses:[], charges:[], covers:[], openings:[], settlements:[], historicalLedger:[], importBatches:[], trash:[], chatLog:[] });
  store.set(TOKEN_KEY, null);
  globalThis.dispatchEvent?.(new Event('lufai:logout')); emit();
}
export async function logout() { const token = state.token; try { await call('logout'); } catch { } if (state.token === token) logoutLocal(); }

export async function connect() {
  startPolling();
  state.token = store.get(TOKEN_KEY);
  if (!state.token) { state.ready = false; emit(); return; }
  try { await refresh(); } catch (e) { state.error = e.message; emit(); }
}
let pollTimer;
function startPolling() {
  if (!pollTimer) pollTimer = setInterval(() => { if (state.token && document.visibilityState === 'visible') refresh().catch(() => {}); }, 45000);
}

// ---- files: compressed on the device, stored in Drive by the server ----
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return file;
  const bmp = await createImageBitmap(file).catch(() => null); if (!bmp) return file;
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  return blob ? new File([blob], (file.name || 'image').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
}
const toB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
export async function upload(file) {
  const token = state.token;
  const f = await shrink(file);
  if (f.size > 8 * 1024 * 1024) throw new Error('حجم فایل بیش از ۸ مگابایت است.');
  const data = await toB64(f);
  if (state.token !== token) throw new Error('نشست تغییر کرده؛ فایل قبلی ارسال نشد.');
  const rec = await call('upload', { name: f.name || 'file', type: f.type, data });
  if (state.token !== token) throw new Error('نشست عوض شده است؛ فایل را در نشست جدید دوباره انتخاب کنید.');
  fileCache.set(rec.id, URL.createObjectURL(f));
  return rec;
}
const fileCache = new Map();
export async function fileBlobUrl(id) {
  if (fileCache.has(id)) return fileCache.get(id);
  const token = state.token;
  const p = call('getFile', { id }).then(r => { if (state.token !== token) throw new Error('نشست تغییر کرده است.'); const bin = atob(r.data), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return URL.createObjectURL(new Blob([u8], { type: r.type })); });
  fileCache.set(id, p);
  try { const url = await p; fileCache.set(id, url); return url; } catch (e) { if (fileCache.get(id) === p) fileCache.delete(id); throw e; }
}
export const cachedFileUrl = id => { const v = fileCache.get(id); return typeof v === 'string' ? v : ''; };
export const canUpload = () => Boolean(state.me);
