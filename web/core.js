// Shared helpers: identity, permissions, fund math, formatting, dialogs.
import { state } from './store.js';
import { fundBalance, money, checkExpense } from './rules.js';
import { todayJ, diffDaysJ, faNum, prettyJ } from './jalali.js';
import { cachedFileUrl, fileBlobUrl } from './store.js';

export const ui = { view: 'agent', fund: null, coverId: null, chat: [], filter: { status: '', q: '' }, aiInfo: {}, archiveQ: '' };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// Keeps codes like «10212-1» in reading order inside Persian text (the bidi algorithm would show «1-10212»).
export const ltrCodes = v => String(v ?? '').replace(/[0-9A-Za-z]+(?:-[0-9A-Za-z]+)+/g, m => '\u2066' + m + '\u2069');
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export { faNum, prettyJ, todayJ };

// Who is signed in (the server decides; the page only mirrors it).
export function me() { return state.me; }
export const role = () => me()?.active === false ? 'none' : me()?.role || 'none';
export const ROLE_NAME = { owner: 'مدیر', accountant: 'حسابدار', custodian: 'تنخواه‌دار', none: 'مهمان' };

// Permission matrix (prototype; production checks the same matrix on the server).
const PERMS = {
  owner: ['expense', 'balance', 'cover', 'charge', 'review', 'issues', 'archive', 'settings', 'members', 'allFunds', 'help', 'chat'],
  accountant: ['balance', 'charge', 'review', 'issues', 'archive', 'settings', 'allFunds', 'help', 'chat'],
  custodian: ['expense', 'balance', 'cover', 'issues', 'archive', 'help', 'chat'],
  none: [],
};
export const can = action => PERMS[role()]?.includes(action) ?? false;

export const custodians = () => state.members.filter(m => m.role === 'custodian' && m.active !== false);
export function activeFundId() {
  if (role() === 'custodian') return me().id;
  const list = custodians();
  if (ui.fund && list.some(c => c.id === ui.fund)) return ui.fund;
  return list[0]?.id || null;
}
// Find which custodian a message is about, by any part of their name (finance roles only).
const norm = s => String(s || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ');
export function findCustodianIn(text) {
  const t = norm(text);
  const hits = custodians().filter(m => norm(m.name).split(/\s+/).some(p => p.length >= 3 && t.includes(p)));
  const exact = custodians().find(m => m.id === text || m.username === text || m.detailCode === text);
  if (exact) return exact;
  return hits.length === 1 ? hits[0] : null;
}
export const memberName = id => state.members.find(m => m.id === id)?.name || 'نامشخص';
export function fundData(fid) {
  const expenses = state.expenses.filter(e => e.custodian === fid);
  const charges = state.charges.filter(c => c.custodian === fid);
  const covers = state.covers.filter(c => c.custodian === fid);
  const opening = state.openings.find(e => e.custodian === fid) || null;
  const settlements = state.settlements.filter(e => e.custodian === fid);
  const b = fundBalance(charges, expenses, opening, settlements);
  return { expenses, charges, covers, opening, settlements, ...b };
}
// All amounts are shown and entered in rial (company decision).
export const unit = () => 'rial';
export const fm = rial => money(rial || 0, unit());
export const fmPlain = rial => ((unit() === 'toman' ? Math.round((rial || 0) / 10) : rial || 0)).toLocaleString('fa-IR');
// Plain digits only ('1e7', '0x10', '12.5' rial are refused, never reinterpreted); toman allows one exact decimal digit.
export const toRial = v => { const s = String(v ?? '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٬,\s]/g, ''); const toman = unit() === 'toman'; if (!(toman ? /^\d+(?:\.\d)?$/ : /^\d+$/).test(s)) return 0; const amount = toman ? Number(s.replace('.', '')) * (s.includes('.') ? 1 : 10) : Number(s); return Number.isSafeInteger(amount) && amount > 0 ? amount : 0; };
export const unitLabel = () => unit() === 'toman' ? 'تومان' : 'ریال';
export const catName = id => state.categories.find(c => c.id === id)?.name || '—';

export function ruleCtx(fid, exp) {
  const fd = fundData(fid);
  const own = exp?.id ? fd.expenses.find(e => e.id === exp.id) : null;
  const balance = fd.balance + (own && own.status !== 'void' && own.paymentSource !== 'personal' ? own.amount : 0);
  return { settings: state.settings, categories: state.categories, today: todayJ(), others: fd.expenses, balance, diffDays: diffDaysJ };
}
export const check = (fid, exp) => checkExpense(exp, ruleCtx(fid, exp));

export function agentCtx() {
  const fid = activeFundId();
  const fd = fid ? fundData(fid) : null;
  return {
    today: todayJ(), categories: state.categories, fundName: fid ? memberName(fid) : '',
    balanceText: fd ? fm(fd.balance) : '-', ceilingText: fm(state.settings.ceiling), noInvoiceText: fm(state.settings.noInvoiceLimit),
  };
}

// Status chip
const TONE = { needs_docs: 'warn', ready: 'ok', in_cover: 'info', approved: 'good', rejected: 'bad', returned: 'warn', void: 'mute', submitted: 'info' };
import { STATUS } from './rules.js';
const COVER_STATUS = { submitted: 'در انتظار بررسی', approved: 'تأیید شده', returned: 'برگشت خورده' };
export const chip = s => `<span class="chip ${TONE[s] || ''}">${esc(STATUS[s] || COVER_STATUS[s] || s)}</span>`;

// Toast and modal (alert/confirm are blocked inside the viewer).
let toastTimer;
export function toast(msg, tone = '') {
  const t = $('#toast'); t.textContent = msg; t.className = 'show ' + tone;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = '', 3200);
}
export function modal(html, onMount) {
  const d = $('#modal'); $('#modal-body').innerHTML = html; d.showModal(); onMount?.(d);
  return () => d.close();
}
export function confirmBox(text, okLabel = 'تأیید') {
  return new Promise(res => {
    modal(`<h3>${esc(text)}</h3><div class="row end"><button class="btn ghost" data-x="0">انصراف</button><button class="btn primary" data-x="1">${esc(okLabel)}</button></div>`, d => {
      d.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { d.close(); res(b.dataset.x === '1'); });
      d.onclose = () => res(false);
    });
  });
}
// Thumbnails load lazily through the server (Drive files are private).
export function fileThumb(f, url) {
  const src = url || cachedFileUrl(f.id);
  const img = /^image\//.test(f.type) ? `<img ${src ? `src="${esc(src)}"` : ''} alt="" loading="lazy">` : '<span class="doc-ic">PDF</span>';
  return `<button type="button" class="thumb" data-fid="${esc(f.id || '')}" title="${esc(f.name)}">${img}<small>${f.kind === 'slip' ? 'فیش' : f.kind === 'invoice' ? 'فاکتور' : 'سند'}</small></button>`;
}
export function hydrateThumbs(root = document) {
  root.querySelectorAll('.thumb[data-fid]:not([data-h])').forEach(async b => {
    b.dataset.h = '1'; const id = b.dataset.fid; if (!id) return;
    const img = b.querySelector('img');
    if (img && !img.getAttribute('src')) { try { img.src = await fileBlobUrl(id); } catch { img.alt = '!'; } }
  });
}
export async function openFile(id, name, type) {
  try {
    const url = await fileBlobUrl(id);
    if (/^image\//.test(type)) modal(`<div class="viewer"><img src="${esc(url)}" alt=""></div><div class="row end"><a class="btn ghost" href="${esc(url)}" download="${esc(name || 'file')}">دانلود</a><button class="btn" data-x>بستن</button></div>`, d => d.querySelector('[data-x]').onclick = () => d.close());
    else { const a = document.createElement('a'); a.href = url; a.download = name || 'file.pdf'; a.click(); }
  } catch (e) { toast(e.message, 'bad'); }
}
