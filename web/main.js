import { state, connect, onChange, login, logout } from './store.js';
import { ui, $, $$, esc, me, role, can, ROLE_NAME, memberName, toast, modal } from './core.js';
import { renderAgent, refreshAgentSide } from './chat.js';
import { renderExpenses, renderCovers, renderArchive, renderCharges, renderSettings, renderMembers, openExpense } from './views.js';
import { renderLedger } from './ledger-view.js';
import { renderLogin, renderChangePassword } from './login.js';

export const LOGO = document.querySelector('.brand img')?.getAttribute('src') || 'brand/lufai-official.webp';
const ICON = {
  agent: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
  expenses: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  covers: '<path d="M4 4h16v6H4zM4 14h16v6H4z"/>',
  ledger: '<path d="M4 3h16v18H4zM8 7h8M8 12h8M8 17h8"/>',
  charges: '<path d="M3 7h18v12H3z"/><path d="M3 11h18M7 15h3"/>',
  archive: '<path d="M3 4h18v4H3zM5 8v12h14V8"/><path d="M10 12h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  members: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c1-4 4-6 7-6s6 2 7 6"/><circle cx="17" cy="7" r="2.5"/><path d="M16 13c3 0 5 2 6 5"/>',
};
const NAV = [
  ['agent', 'دستیار', 'chat'], ['expenses', 'هزینه‌ها', 'balance'], ['covers', 'روکش‌ها', 'archive'], ['charges', 'شارژ', 'balance'],
  ['ledger', 'گردش و مانده‌ها', 'balance'], ['archive', 'بایگانی', 'archive'], ['settings', 'قوانین و کدینگ', 'settings'], ['members', 'اعضا', 'members'],
];
const VIEWS = { ledger:renderLedger, agent: renderAgent, expenses: renderExpenses, covers: renderCovers, charges: renderCharges, archive: renderArchive, settings: renderSettings, members: renderMembers };

let lastView = null, pending = false;
function shell() {
  const m = me(), r = role();
  const nav = NAV.filter(([, , p]) => can(p));
  if (!nav.some(([v]) => v === ui.view)) ui.view = 'agent';
  $('#nav').innerHTML = nav.map(([v, label]) => `<button class="nav-i ${ui.view === v ? 'on' : ''}" data-v="${v}"><svg viewBox="0 0 24 24">${ICON[v]}</svg><span>${label}</span>${v === 'covers' && can('review') ? badge(state.covers.filter(c => c.status === 'submitted').length) : ''}${v === 'expenses' ? badge(needCount()) : ''}</button>`).join('');
  $('#nav').insertAdjacentHTML('beforeend', `<button class="nav-i mobile-only" id="mAcc"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg><span>حساب</span></button>`);
  $$('.nav-i[data-v]').forEach(b => b.onclick = () => { ui.view = b.dataset.v; ui.coverId = null; render(true); });
  $('#mAcc').onclick = () => modal(`<h3>${esc(m?.name || '')}</h3><p class="muted">${esc(ROLE_NAME[r])} · <span dir="ltr">${esc(m?.username || '')}</span></p>
    <div class="row end"><button class="btn ghost" id="mPw">تغییر رمز</button><button class="btn primary" id="mOutB">خروج</button></div>`, d => {
    d.querySelector('#mPw').onclick = () => { d.close(); ui.changePw = true; render(true); };
    d.querySelector('#mOutB').onclick = async () => { d.close(); await logout(); resetUi(); render(true); };
  });
  $('#who').innerHTML = `<span class="avatar">${esc((m?.name || '؟').slice(0, 1))}</span><span class="who-t"><b>${esc(m?.name || '')}</b><small>${esc(ROLE_NAME[r])} · <span dir="ltr">${esc(m?.username || '')}</span></small></span>
    <span class="row who-act"><button class="link" id="chpw">تغییر رمز</button><button class="link" id="out">خروج</button></span>`;
  $('#out').onclick = async () => { await logout(); resetUi(); render(true); };
  $('#chpw').onclick = () => { ui.changePw = true; render(true); };
}
// A new sign-in starts clean: no conversation, filters or selections from the previous user.
function resetUi() { Object.assign(ui, { view: 'agent', chat: [], fund: null, coverId: null, catDraft: null, settingsDraft:null, ledgerImport:null, ledgerFund:null, chargeRequestIds:{}, decisions: null, composer: '', fundQ: '', chargeQ: '', memberQ: '', changePw: false, filter: { status: '', q: '' } }); }
const badge = n => n ? `<em class="badge">${n.toLocaleString('fa-IR')}</em>` : '';
function needCount() {
  const ids = can('allFunds') ? null : [me()?.id];
  return state.expenses.filter(e => (!ids || ids.includes(e.custodian)) && ['needs_docs', 'returned'].includes(e.status)).length;
}

function render(force = false) {
  const app = $('.app'), view = $('#view');
  if (!state.token || !state.me) { app.classList.add('signed-out'); lastView = 'login'; return renderLogin(view, async (u, p) => { await login(u, p); resetUi(); render(true); }); }
  app.classList.remove('signed-out');
  if (!state.ready) { view.innerHTML = `<div class="loading"><img src="${LOGO}" alt=""><p>${esc(state.error || 'در حال دریافت اطلاعات…')}</p></div>`; return; }
  if (state.me.mustChange || ui.changePw) { lastView = 'pw'; shell(); return renderChangePassword(view, state.me.mustChange, () => { ui.changePw = false; render(true); }); }
  shell();
  // Do not wipe a form the person is typing in; redraw when they leave it.
  const a = document.activeElement;
  if (!force && a && view.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { pending = true; if (ui.view === 'agent') refreshAgentSide(); return; }
  if (!force && ui.view === 'agent' && lastView === 'agent') { refreshAgentSide(); return; }
  if ($('#modal').open && !force) { pending = true; return; }
  lastView = ui.view;
  VIEWS[ui.view](view);
}

document.addEventListener('focusout', () => setTimeout(() => { if (pending && !(document.activeElement && $('#view').contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { pending = false; render(); } }, 50));
$('#modal').addEventListener('close', () => { if (pending) { pending = false; render(); } });
addEventListener('lufai:logout', () => { resetUi(); $('#modal')?.close(); });
addEventListener('lufai:render', () => render(true));
addEventListener('lufai:expense', e => openExpense(e.detail));
let raf; onChange(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => render()); });

render();
connect().catch(e => { state.error = 'اتصال برقرار نشد.'; render(); console.error(e); });
