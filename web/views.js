// Non-chat screens: expenses, covers & review, archive, charges, rules, members.
import { state, upload } from './store.js';
import { ui, $, $$, esc, me, role, can, ROLE_NAME, activeFundId, fundData, memberName, custodians, fm, fmPlain, toRial, unitLabel,
  check, toast, modal, confirmBox, chip, fileThumb, hydrateThumbs, openFile, catName, todayJ, prettyJ } from './core.js';
import { saveExpense, voidExpense, decideCover, setVoucherNo, recordCharge, saveSettings, saveMember, importAccounts } from './actions.js';
import { METHODS, STATUS, buildVoucher, topUpAmount } from './rules.js';
import { parseJ } from './jalali.js';
import { exportVoucher, exportCover, readChartFile } from './export.js';
import { go, openCoverCard } from './chat.js';

const fundPicker = () => can('allFunds') && custodians().length ? `<label class="fund-pick">تنخواه<select id="fundSel">${custodians().map(m => `<option value="${esc(m.id)}" ${m.id === activeFundId() ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : '';
const wireFund = () => { const s = $('#fundSel'); if (s) s.onchange = () => { ui.fund = s.value; go(ui.view); }; };
const thumbs = root => { hydrateThumbs(root); root.querySelectorAll('.thumb[data-fid]').forEach(b => { if (b.dataset.fid) b.onclick = () => openFile(b.dataset.fid, b.title, b.querySelector('img') ? 'image/jpeg' : 'application/pdf'); }); };
const empty = t => `<div class="empty"><img src="brand/lufai-official.webp" alt=""><p>${esc(t)}</p></div>`;

// ---------- expenses ----------
export function renderExpenses(view) {
  const fid = activeFundId();
  if (!fid) { view.innerHTML = empty('هنوز تنخواه‌داری تعریف نشده.'); return; }
  const fd = fundData(fid), f = ui.filter;
  const list = fd.expenses.filter(e => (!f.status || e.status === f.status) && (!f.q || (e.description + e.vendor + e.amount).includes(f.q))).sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created));
  view.innerHTML = `<header class="vh"><div><h1>هزینه‌ها</h1><p>${esc(memberName(fid))} · ${list.length.toLocaleString('fa-IR')} قلم</p></div>${fundPicker()}</header>
  <div class="toolbar"><input id="q" type="search" placeholder="جستجو در شرح، فروشنده یا مبلغ" value="${esc(f.q)}">
    <select id="st"><option value="">همهٔ وضعیت‌ها</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    ${can('expense') ? '<button class="btn primary" id="newExp">هزینهٔ جدید با دستیار</button>' : ''}</div>
  ${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>تاریخ</th><th>شرح</th><th>سرفصل</th><th>روش</th><th>مدارک</th><th class="num">مبلغ</th><th>وضعیت</th></tr></thead><tbody>
  ${list.map(e => `<tr class="click" data-exp="${esc(e.id)}"><td>${esc(e.date)}</td><td>${esc(e.description)}${e.warns?.length ? ' <span class="dot warn" title="' + esc(e.warns.join(' | ')) + '"></span>' : ''}</td><td>${esc(catName(e.categoryId))}</td><td>${esc(METHODS[e.method] || '')}</td><td>${(e.invoices?.length || 0) + (e.slips?.length || 0) ? `${(e.invoices?.length || 0).toLocaleString('fa-IR')} فاکتور · ${(e.slips?.length || 0).toLocaleString('fa-IR')} فیش` : '—'}</td><td class="num">${esc(fm(e.amount))}</td><td>${chip(e.status)}</td></tr>`).join('')}</tbody></table></div>` : empty('هزینه‌ای با این فیلتر نیست.')}`;
  wireFund();
  $('#q').oninput = e => { f.q = e.target.value; clearTimeout(ui.qt); ui.qt = setTimeout(() => go('expenses'), 300); };
  $('#st').onchange = e => { f.status = e.target.value; go('expenses'); };
  $('#newExp')?.addEventListener('click', () => go('agent'));
  $$('[data-exp]', view).forEach(r => r.onclick = () => openExpense(r.dataset.exp));
}

export function openExpense(id) {
  const e = state.expenses.find(x => x.id === id); if (!e) return;
  const editable = can('expense') && ['needs_docs', 'ready', 'returned'].includes(e.status) && (role() !== 'custodian' || e.custodian === me().id);
  const draft = { ...e, invoices: [...(e.invoices || [])], slips: [...(e.slips || [])] };
  const draw = d => {
    const r = check(e.custodian, draft);
    d.querySelector('#modal-body').innerHTML = `<div class="mh"><h3>${esc(e.description)}</h3>${chip(e.status)}</div>
    ${editable ? `<div class="grid2">
      <label>مبلغ (${unitLabel()})<input data-f="amount" inputmode="numeric" value="${esc(fmPlain(draft.amount))}"></label>
      <label>تاریخ<input data-f="date" dir="ltr" value="${esc(draft.date)}"></label>
      <label class="span2">شرح<input data-f="description" value="${esc(draft.description)}"></label>
      <label>سرفصل<select data-f="categoryId">${state.categories.filter(c => c.active !== false).map(c => `<option value="${esc(c.id)}" ${c.id === draft.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>روش<select data-f="method">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}" ${k === draft.method ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>`
    : `<dl class="kv"><dt>تنخواه</dt><dd>${esc(memberName(e.custodian))}</dd><dt>مبلغ</dt><dd>${esc(fm(e.amount))}</dd><dt>تاریخ</dt><dd>${esc(prettyJ(e.date))}</dd><dt>سرفصل</dt><dd>${esc(catName(e.categoryId))} <small>(${esc(state.categories.find(c => c.id === e.categoryId)?.code || '')})</small></dd><dt>روش</dt><dd>${esc(METHODS[e.method] || '')}</dd>${e.vendor ? `<dt>فروشنده</dt><dd>${esc(e.vendor)}</dd>` : ''}${e.note ? `<dt>یادداشت</dt><dd>${esc(e.note)}</dd>` : ''}</dl>`}
    <h4>مدارک</h4><div class="atts">${[...draft.invoices.map(f => ({ ...f, kind: 'invoice' })), ...draft.slips.map(f => ({ ...f, kind: 'slip' }))].map(f => fileThumb(f)).join('') || '<p class="muted">مدرکی پیوست نشده.</p>'}</div>
    ${editable ? `<div class="row"><label class="btn small ghost">+ فاکتور<input type="file" accept="image/*,application/pdf" hidden data-up="invoices"></label><label class="btn small ghost">+ فیش پرداخت<input type="file" accept="image/*,application/pdf" hidden data-up="slips"></label></div>` : ''}
    <div class="checks">${r.missing.length ? `<p class="warn-t">کمبود: ${esc(r.missing.join('، '))}</p>` : ''}${r.warns.map(w => `<p class="warn-t">! ${esc(w)}</p>`).join('')}</div>
    <details><summary>سابقهٔ تغییرات</summary><ul class="hist">${(e.history || []).map(h => `<li>${esc(h.action)} · ${esc(h.byName || '')} · ${esc(new Date(h.at).toLocaleString('fa-IR'))}</li>`).join('')}</ul></details>
    <div class="row end">${editable ? '<button class="btn ghost danger" data-act="void">لغو هزینه</button><button class="btn primary" data-act="save">ذخیره</button>' : ''}<button class="btn ghost" data-act="close">بستن</button></div>`;
    thumbs(d);
    d.querySelectorAll('[data-f]').forEach(i => i.onchange = () => { const k = i.dataset.f; draft[k] = k === 'amount' ? toRial(i.value) : k === 'date' ? (parseJ(i.value) || i.value) : i.value; draw(d); });
    d.querySelectorAll('[data-up]').forEach(i => i.onchange = async () => { try { for (const f of i.files) draft[i.dataset.up].push({ ...(await upload(f)), kind: i.dataset.up === 'slips' ? 'slip' : 'invoice' }); draw(d); } catch (err) { toast(err.message, 'bad'); } });
    d.querySelector('[data-act="close"]').onclick = () => d.close();
    d.querySelector('[data-act="save"]')?.addEventListener('click', async () => { try { await saveExpense(draft, e.custodian); d.close(); toast('ذخیره شد.', 'ok'); } catch (err) { toast(err.message, 'bad'); } });
    d.querySelector('[data-act="void"]')?.addEventListener('click', async () => { d.close(); if (await confirmBox('این هزینه لغو شود؟', 'لغو هزینه')) { try { await voidExpense(e.id); toast('لغو شد.'); } catch (err) { toast(err.message, 'bad'); } } });
  };
  modal('', draw);
}

// ---------- covers ----------
export function renderCovers(view) {
  if (ui.coverId) return renderCover(view, ui.coverId);
  const finance = can('review');
  const fid = activeFundId();
  const list = state.covers.filter(c => finance ? true : c.custodian === fid).sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  const queue = list.filter(c => c.status === 'submitted');
  view.innerHTML = `<header class="vh"><div><h1>${finance ? 'کارتابل روکش‌ها' : 'روکش‌های من'}</h1><p>${queue.length.toLocaleString('fa-IR')} روکش در انتظار بررسی</p></div>
    ${can('cover') ? '<button class="btn primary" id="newCover">بستن روکش جدید</button>' : ''}</header>
    ${list.length ? `<div class="cards">${list.map(c => `<button class="cover-tile ${c.status}" data-cover="${esc(c.id)}">
      <span class="ct-h"><b>${esc(c.no)}</b>${chip(c.status)}</span><span>${esc(memberName(c.custodian))}</span>
      <span class="ct-amt">${esc(fm(c.total))}</span><small>${esc(c.from)} تا ${esc(c.to)} · ${c.items.length.toLocaleString('fa-IR')} قلم</small></button>`).join('')}</div>` : empty('هنوز روکشی ارسال نشده.')}`;
  $('#newCover')?.addEventListener('click', openCoverCard);
  $$('[data-cover]', view).forEach(b => b.onclick = () => { ui.coverId = b.dataset.cover; go('covers'); });
}

function renderCover(view, id) {
  const c = state.covers.find(x => x.id === id);
  if (!c || (!can('allFunds') && c.custodian !== me().id)) { ui.coverId = null; return renderCovers(view); }
  const items = state.expenses.filter(e => c.items.includes(e.id));
  const reviewing = can('review') && c.status === 'submitted';
  ui.decisions ||= {}; ui.decisions[id] ||= { ...(c.decisions || {}) };
  const dec = ui.decisions[id];
  const custodian = state.members.find(m => m.id === c.custodian);
  const preview = buildVoucher({ ...c, decisions: dec }, items, state.categories, state.settings, custodian);
  const v = c.voucher || (reviewing ? preview : null);
  view.innerHTML = `<header class="vh"><div><button class="link" id="back">← همهٔ روکش‌ها</button><h1>روکش ${esc(c.no)}</h1>
    <p>${esc(memberName(c.custodian))} · ${esc(c.from)} تا ${esc(c.to)} · ارسال ${esc(c.submittedDate || '')}</p></div>${chip(c.status)}</header>
  ${c.status === 'returned' ? `<div class="alert warn">برگشت خورده: ${esc(c.reason || '')}</div>` : ''}
  <div class="review">${items.map(e => { const d = dec[e.id] || {}; const cat = state.categories.find(x => x.id === (d.categoryId || e.categoryId));
    return `<article class="ri ${d.status === 'rejected' ? 'rej' : ''}"><div class="ri-docs">${[...(e.invoices || []).map(f => ({ ...f, kind: 'invoice' })), ...(e.slips || []).map(f => ({ ...f, kind: 'slip' }))].map(f => fileThumb(f)).join('') || '<span class="nodoc">بدون مدرک' + (cat?.exempt ? ' (معاف)' : '') + '</span>'}</div>
    <div class="ri-body"><b>${esc(e.description)}</b><small>${esc(e.date)} · ${esc(METHODS[e.method] || '')}${e.vendor ? ' · ' + esc(e.vendor) : ''}</small>
      ${e.warns?.length ? `<small class="warn-t">${esc(e.warns.join(' | '))}</small>` : ''}
      ${reviewing ? `<div class="ri-ctl"><select data-cat="${esc(e.id)}">${state.categories.filter(x => x.active !== false).map(x => `<option value="${esc(x.id)}" ${x.id === cat?.id ? 'selected' : ''}>${esc(x.name)} · ${esc(x.code)}</option>`).join('')}</select>
        <label class="tog"><input type="checkbox" data-rej="${esc(e.id)}" ${d.status === 'rejected' ? 'checked' : ''}> رد</label>
        ${d.status === 'rejected' ? `<input data-why="${esc(e.id)}" placeholder="دلیل رد" value="${esc(d.reason || '')}">` : ''}</div>` : `<small>${esc(cat?.name || '')} · ${esc(cat?.code || '')}${d.status === 'rejected' ? ' · <b class="bad-t">رد: ' + esc(d.reason || '') + '</b>' : ''}</small>`}
    </div><div class="ri-amt">${esc(fm(e.amount))}</div></article>`; }).join('')}</div>
  ${v ? `<section class="voucher"><h3>${c.voucher ? 'سند صادرشده' : 'پیش‌نمایش سند'}</h3>
    <div class="table-wrap"><table><thead><tr><th>کد معین</th><th>تفصیلی</th><th>شرح</th><th class="num">بدهکار (ریال)</th><th class="num">بستانکار (ریال)</th></tr></thead><tbody>
    ${v.lines.map(l => `<tr><td>${esc(l.code)}</td><td>${esc(l.detail)}</td><td>${esc(l.desc)}</td><td class="num">${l.debit ? l.debit.toLocaleString('fa-IR') : ''}</td><td class="num">${l.credit ? l.credit.toLocaleString('fa-IR') : ''}</td></tr>`).join('')}
    <tr class="tot"><td colspan="3">جمع</td><td class="num">${v.lines.reduce((s, l) => s + l.debit, 0).toLocaleString('fa-IR')}</td><td class="num">${v.lines.reduce((s, l) => s + l.credit, 0).toLocaleString('fa-IR')}</td></tr></tbody></table></div>
    ${(preview.problems || []).length && !c.voucher ? `<p class="warn-t">${esc(preview.problems.join(' | '))}</p>` : ''}
    ${v.rejected ? `<p class="warn-t">مبلغ ردشده ${esc(fm(v.rejected))} از سند خارج و بدهی تنخواه‌دار می‌شود.</p>` : ''}</section>` : ''}
  <div class="row end sticky-actions">
    ${reviewing ? `<button class="btn ghost" id="ret">برگشت برای اصلاح</button><button class="btn primary" id="ok" ${preview.balanced ? '' : 'disabled'}>تأیید و صدور سند</button>` : ''}
    ${c.status === 'approved' && can('review') ? `<label class="inline">شماره سند سپیدار<input id="vno" dir="ltr" value="${esc(c.voucher?.no || '')}" size="8"></label><button class="btn" id="saveNo">ثبت</button><button class="btn primary" id="xls">خروجی سند سپیدار</button>` : ''}
    <button class="btn ghost" id="xc">خروجی اکسل روکش</button></div>`;
  thumbs(view);
  $('#back').onclick = () => { ui.coverId = null; go('covers'); };
  $$('[data-cat]').forEach(s => s.onchange = () => { dec[s.dataset.cat] = { ...dec[s.dataset.cat], categoryId: s.value }; go('covers'); });
  $$('[data-rej]').forEach(s => s.onchange = () => { dec[s.dataset.rej] = { ...dec[s.dataset.rej], status: s.checked ? 'rejected' : 'approved' }; go('covers'); });
  $$('[data-why]').forEach(s => s.onchange = () => { dec[s.dataset.why].reason = s.value; });
  $('#ok')?.addEventListener('click', async () => {
    if (Object.values(dec).some(d => d.status === 'rejected' && !d.reason)) return toast('برای هر قلم ردشده دلیل بنویسید.', 'bad');
    if (!await confirmBox(`روکش ${c.no} تأیید و سند ${fm(preview.total)} صادر شود؟`, 'تأیید و صدور سند')) return;
    try { await decideCover(id, dec, 'approve'); toast('روکش تأیید و سند صادر شد.', 'ok'); } catch (e) { toast(e.message, 'bad'); }
  });
  $('#ret')?.addEventListener('click', () => modal(`<h3>برگشت روکش برای اصلاح</h3><label>دلیل<textarea id="why" rows="3"></textarea></label><div class="row end"><button class="btn ghost" data-x>انصراف</button><button class="btn primary" id="doRet">برگشت</button></div>`, d => {
    d.querySelector('[data-x]').onclick = () => d.close();
    d.querySelector('#doRet').onclick = async () => { const why = d.querySelector('#why').value.trim(); if (!why) return toast('دلیل را بنویسید.', 'bad'); d.close(); try { await decideCover(id, dec, 'return', why); toast('روکش برگشت خورد.'); } catch (e) { toast(e.message, 'bad'); } };
  }));
  $('#saveNo')?.addEventListener('click', async () => { try { await setVoucherNo(id, $('#vno').value.trim()); toast('شماره سند ثبت شد.', 'ok'); } catch (e) { toast(e.message, 'bad'); } });
  $('#xls')?.addEventListener('click', () => exportVoucher(state.covers.find(x => x.id === id)));
  $('#xc').onclick = () => exportCover(c);
}

// ---------- archive ----------
export function renderArchive(view) {
  const q = ui.archiveQ || '';
  const mine = c => can('allFunds') || c.custodian === me().id;
  const list = state.covers.filter(c => mine(c) && c.status !== 'submitted').filter(c => !q || (c.no + memberName(c.custodian) + c.from + c.to + (c.voucher?.no || '')).includes(q)).sort((a, b) => b.to.localeCompare(a.to));
  const files = c => state.expenses.filter(e => c.items.includes(e.id)).reduce((n, e) => n + (e.invoices?.length || 0) + (e.slips?.length || 0), 0);
  view.innerHTML = `<header class="vh"><div><h1>بایگانی روکش‌ها و ضمائم</h1><p>هر روکش با اقلام، فاکتورها، فیش‌ها، سند و سابقهٔ تأیید</p></div></header>
  <div class="toolbar"><input id="aq" type="search" placeholder="جستجو: شماره روکش، نام، تاریخ یا شماره سند" value="${esc(q)}"></div>
  ${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>روکش</th><th>تنخواه‌دار</th><th>بازه</th><th>اقلام</th><th>ضمائم</th><th class="num">مبلغ</th><th>سند سپیدار</th><th>وضعیت</th></tr></thead><tbody>
  ${list.map(c => `<tr class="click" data-cover="${esc(c.id)}"><td>${esc(c.no)}</td><td>${esc(memberName(c.custodian))}</td><td>${esc(c.from)} – ${esc(c.to)}</td><td>${c.items.length.toLocaleString('fa-IR')}</td><td>${files(c).toLocaleString('fa-IR')}</td><td class="num">${esc(fm(c.total))}</td><td>${esc(c.voucher?.no || '—')}</td><td>${chip(c.status)}</td></tr>`).join('')}</tbody></table></div>` : empty('بایگانی خالی است؛ روکش‌های تأییدشده و برگشتی اینجا می‌آیند.')}`;
  $('#aq').oninput = e => { ui.archiveQ = e.target.value; clearTimeout(ui.qt); ui.qt = setTimeout(() => go('archive'), 300); };
  $$('[data-cover]', view).forEach(r => r.onclick = () => { ui.coverId = r.dataset.cover; go('covers'); });
}

// ---------- charges ----------
export function renderCharges(view) {
  const fid = activeFundId();
  if (!fid) { view.innerHTML = empty('هنوز تنخواه‌داری تعریف نشده.'); return; }
  const fd = fundData(fid), sug = topUpAmount(fd.balance, state.settings);
  const lastApproved = fd.covers.filter(c => c.status === 'approved').sort((a, b) => b.reviewedDate?.localeCompare(a.reviewedDate))[0];
  view.innerHTML = `<header class="vh"><div><h1>شارژ تنخواه</h1><p>${esc(memberName(fid))} · مانده ${esc(fm(fd.balance))} از سقف ${esc(fm(state.settings.ceiling))}</p></div>${fundPicker()}</header>
  ${can('charge') ? `<form class="panel" id="chf"><h3>ثبت شارژ جدید</h3><div class="grid3">
    <label>مبلغ (${unitLabel()})<input name="amount" inputmode="numeric" value="${esc(fmPlain(sug))}"></label>
    <label>تاریخ<input name="date" dir="ltr" value="${esc(todayJ())}"></label>
    <label>روش<select name="method"><option value="transfer">انتقال بانکی</option><option value="cash">نقدی</option><option value="card">کارت</option></select></label>
    <label>شماره پیگیری<input name="reference" dir="ltr"></label><label class="span2">توضیح<input name="note"></label></div>
    <p class="muted">پیشنهاد سیستم: شارژ تا سقف ${esc(fm(sug))}${lastApproved ? ` · مبلغ آخرین روکش تأییدشده ${esc(fm(lastApproved.voucher?.total || 0))}` : ''}</p>
    <div class="row end"><button class="btn primary">ثبت شارژ</button></div></form>` : ''}
  ${chargesTable(fid)}`;
  wireFund();
  $('#chQ')?.addEventListener('input', e => { ui.chargeQ = e.target.value; filterCharges(); });
  filterCharges();
  $('#chf')?.addEventListener('submit', async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const date = parseJ(f.get('date')); if (!date) return toast('تاریخ نامعتبر است.', 'bad');
    try { await recordCharge(fid, toRial(f.get('amount')), { date, method: f.get('method'), reference: f.get('reference'), note: f.get('note') }); toast('شارژ ثبت شد.', 'ok'); } catch (err) { toast(err.message, 'bad'); }
  });
}

const CHARGE_METHOD = { transfer: 'انتقال بانکی', cash: 'نقدی', card: 'کارت' };
// One history table. Finance roles see every fund with a filter; custodians see their own.
function chargesTable(fid) {
  const all = can('allFunds');
  const list = state.charges.filter(c => all || c.custodian === fid).sort((a, b) => (b.date + (b.created || '')).localeCompare(a.date + (a.created || '')));
  const head = `<div class="row between"><h3>سابقهٔ شارژ${all ? '' : ' ' + esc(memberName(fid))}</h3>
    <input id="chQ" type="search" class="search" placeholder="جستجو: نام، تاریخ، مبلغ، پیگیری یا توضیح" value="${esc(ui.chargeQ || '')}" aria-label="جستجو در شارژها"></div>`;
  if (!list.length) return head + empty('شارژی ثبت نشده.');
  return head + `<div class="table-wrap"><table class="stack" id="chT"><thead><tr><th>تاریخ</th>${all ? '<th>تنخواه‌دار</th>' : ''}<th>روش</th><th>پیگیری</th><th>توضیح</th><th class="num">مبلغ</th></tr></thead><tbody>${list.map(c => `<tr data-s="${esc([c.date, memberName(c.custodian), c.reference, c.note, c.amount, fm(c.amount)].join(' '))}"><td class="nw">${esc(c.date)}</td>${all ? `<td class="nw">${esc(memberName(c.custodian))}</td>` : ''}<td class="nw">${esc(CHARGE_METHOD[c.method] || c.method)}</td><td>${esc(c.reference)}</td><td>${esc(c.note)}</td><td class="num">${esc(fm(c.amount))}</td></tr>`).join('')}</tbody></table><p class="muted pad" id="chNone" hidden>نتیجه‌ای پیدا نشد.</p></div>`;
}
// Filter rows in place so the search box keeps focus while typing.
const normQ = s => String(s || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٬,\u200c]/g, '').toLowerCase();
function filterCharges() {
  const q = normQ(ui.chargeQ).trim().split(/\s+/).filter(Boolean); let shown = 0;
  $$('#chT tbody tr').forEach(tr => { const t = normQ(tr.dataset.s); const ok = q.every(w => t.includes(w)); tr.hidden = !ok; if (ok) shown++; });
  const none = $('#chNone'); if (none) none.hidden = shown > 0;
}

// ---------- rules & chart ----------
export function renderSettings(view) {
  const s = state.settings, cats = ui.catDraft || (ui.catDraft = state.categories.map(c => ({ ...c })));
  const tom = v => fmPlain(v);
  const coaOpts = state.coa.filter(a => /^6/.test(a.code));
  view.innerHTML = `<header class="vh"><div><h1>قوانین تنخواه و کدینگ</h1><p>${s.rulesConfirmed ? `فعال از ${esc(s.rulesDate || '')} · ${esc(memberName(s.rulesBy))}` : 'هنوز تأیید نشده؛ تنخواه‌داران تا تأیید نمی‌توانند هزینه ثبت کنند.'}</p></div>${s.rulesConfirmed ? '<span class="chip good">قوانین فعال</span>' : '<span class="chip warn">در انتظار تأیید</span>'}</header>
  <form id="rf" class="panel"><h3>قوانین</h3><div class="grid3">
    <label>نام شرکت<input name="company" value="${esc(s.company)}"></label>
    <label>سقف تنخواه هر نفر (${unitLabel()})<input name="ceiling" inputmode="numeric" value="${esc(tom(s.ceiling))}"></label>
    <label>حد بدون فاکتور (${unitLabel()})<input name="noInvoiceLimit" inputmode="numeric" value="${esc(tom(s.noInvoiceLimit))}"></label>
    <label>سقف هر قلم (${unitLabel()}، خالی=ندارد)<input name="maxSingle" inputmode="numeric" value="${s.maxSingle ? esc(tom(s.maxSingle)) : ''}"></label>
    <label>حداکثر عمر هزینه (روز)<input name="maxAgeDays" inputmode="numeric" value="${esc(s.maxAgeDays)}"></label>
    <label>معین تنخواه‌گردان<input name="pettyCode" dir="ltr" value="${esc(s.pettyCode)}" list="coaAll"></label>
    <label class="tog span2"><input type="checkbox" name="slipRequired" ${s.slipRequired ? 'checked' : ''}> برای پرداخت کارتی/انتقالی بالای حد، فیش پرداخت هم اجباری باشد</label></div></form>
  <section class="panel"><div class="row between"><h3>سرفصل‌های هزینهٔ تنخواه</h3><span class="row"><label class="btn small ghost">ورود کدینگ سپیدار (xls)<input type="file" id="coaFile" accept=".xls,.xlsx" hidden></label><button class="btn small" id="addCat">+ سرفصل</button></span></div>
    <p class="muted">${state.coa.length ? `کدینگ سپیدار: ${state.coa.length.toLocaleString('fa-IR')} معین بارگذاری شده.` : 'کدینگ سپیدار بارگذاری نشده.'} «معاف» یعنی بدون هیچ مدرکی پذیرفته می‌شود (مثل نان و بنزین). کلیدواژه‌ها به دستیار برای دسته‌بندی کمک می‌کند.</p>
    <div class="table-wrap"><table class="cats"><thead><tr><th>عنوان</th><th>کد معین</th><th>تفصیلی/مرکز هزینه</th><th>معاف</th><th>کلیدواژه‌ها</th><th>فعال</th></tr></thead><tbody>
    ${cats.map((c, i) => `<tr><td><input data-c="${i}" data-k="name" value="${esc(c.name)}"></td><td><input data-c="${i}" data-k="code" dir="ltr" list="coa6" value="${esc(c.code)}" size="8"><small class="coa-n">${esc(state.coa.find(a => a.code === c.code)?.name || (state.coa.length && c.code ? '⚠ در کدینگ نیست' : ''))}</small></td>
      <td><input data-c="${i}" data-k="detail" dir="ltr" value="${esc(c.detail || '')}" size="6"></td><td><input type="checkbox" data-c="${i}" data-k="exempt" ${c.exempt ? 'checked' : ''}></td>
      <td><input data-c="${i}" data-k="keywords" value="${esc(c.keywords || '')}"></td><td><input type="checkbox" data-c="${i}" data-k="active" ${c.active !== false ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>
    <datalist id="coa6">${coaOpts.map(a => `<option value="${esc(a.code)}">${esc(a.name)}</option>`).join('')}</datalist>
    <datalist id="coaAll">${state.coa.map(a => `<option value="${esc(a.code)}">${esc(a.name)}</option>`).join('')}</datalist></section>
  <div class="row end sticky-actions"><button class="btn ghost" id="saveR">ذخیره پیش‌نویس</button><button class="btn primary" id="confR">ذخیره و ${s.rulesConfirmed ? 'به‌روزرسانی' : 'فعال‌سازی'} قوانین</button></div>`;
  $$('[data-c]').forEach(i => i.onchange = () => { const c = cats[+i.dataset.c]; c[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value.trim(); if (i.dataset.k === 'code') go('settings'); });
  $('#addCat').onclick = () => { cats.push({ id: 'c' + Date.now().toString(36), name: 'سرفصل جدید', code: '', exempt: false, keywords: '', active: true }); go('settings'); };
  $('#coaFile').onchange = async e => { try { const accounts = await readChartFile(e.target.files[0]); const n = await importAccounts(accounts); toast(`${Number(n).toLocaleString('fa-IR')} معین وارد شد.`, 'ok'); } catch (err) { toast(err.message, 'bad'); } };
  const collect = () => { const f = new FormData($('#rf')); return { company: f.get('company').trim(), displayUnit: 'rial', ceiling: toRialU(f.get('ceiling'), 'rial'), noInvoiceLimit: toRialU(f.get('noInvoiceLimit'), 'rial'), maxSingle: f.get('maxSingle') ? toRialU(f.get('maxSingle'), 'rial') : 0, maxAgeDays: Math.max(1, parseInt(f.get('maxAgeDays')) || 60), pettyCode: f.get('pettyCode').trim(), slipRequired: f.get('slipRequired') === 'on' }; };
  const validate = (x) => { if (!x.ceiling) return 'سقف تنخواه معتبر نیست.'; if (!x.noInvoiceLimit || x.noInvoiceLimit >= x.ceiling) return 'حد بدون فاکتور باید کمتر از سقف باشد.'; if (!x.pettyCode) return 'معین تنخواه لازم است.'; if (cats.some(c => c.active !== false && !c.code)) return 'همهٔ سرفصل‌های فعال کد معین لازم دارند.'; if (state.coa.length && cats.some(c => c.active !== false && !state.coa.some(a => a.code === c.code))) return 'کد معین بعضی سرفصل‌ها در کدینگ سپیدار نیست.'; return ''; };
  const run = async confirm => { const x = collect(), err = validate(x); if (err && confirm) return toast(err, 'bad'); try { await saveSettings(x, cats, confirm); ui.catDraft = null; toast(confirm ? 'قوانین فعال شد.' : 'ذخیره شد.', 'ok'); } catch (e) { toast(e.message, 'bad'); } };
  $('#saveR').onclick = () => run(false); $('#confR').onclick = () => run(true);
}
const toRialU = (v, u) => { const n = Number(String(v ?? '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٬,\s]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(u === 'toman' ? n * 10 : n) : 0; };

// ---------- members (owner) ----------
export function renderMembers(view) {
  const ms = state.members.slice().sort((a, b) => (a.role + a.name).localeCompare(b.role + b.name));
  const det = state.details.filter(d => d.kind === 'custodian');
  view.innerHTML = `<header class="vh"><div><h1>اعضا و دسترسی‌ها</h1><p>هر نفر نام کاربری و رمز خودش را دارد. رمز اولیه یک بار نمایش داده می‌شود و در اولین ورود باید عوض شود.</p></div><button class="btn primary" id="addM">+ عضو</button></header>
  <div class="perm-grid"><div><b>مدیر</b><p>همهٔ تنخواه‌ها، شارژ، بررسی و سند، قوانین، اعضا، ثبت هزینه برای هر تنخواه</p></div><div><b>حسابدار</b><p>همهٔ تنخواه‌ها، شارژ، بررسی روکش و سند سپیدار، قوانین و کدینگ، بایگانی</p></div><div><b>تنخواه‌دار</b><p>فقط تنخواه خودش: ثبت هزینه و مدرک، روکش، مانده، بایگانی خودش</p></div></div>
  <div class="toolbar"><input id="mq" type="search" placeholder="جستجوی نام، نام کاربری یا تفصیلی" value="${esc(ui.memberQ || '')}"></div>
  <div class="table-wrap"><table class="stack" id="mT"><thead><tr><th>نام</th><th>نام کاربری</th><th>نقش</th><th>تفصیلی</th><th>وضعیت</th><th></th></tr></thead><tbody>
  ${ms.map(m => `<tr data-s="${esc(m.name + ' ' + m.username + ' ' + (m.detailCode || ''))}"><td>${esc(m.name)}</td><td dir="ltr">${esc(m.username)}</td><td>${esc(ROLE_NAME[m.role])}</td><td dir="ltr">${esc(m.detailCode || '—')}</td>
    <td>${m.active === false ? '<span class="chip mute">غیرفعال</span>' : m.mustChange ? '<span class="chip warn">منتظر تغییر رمز</span>' : '<span class="chip ok">فعال</span>'}</td>
    <td class="row"><button class="btn small ghost" data-edit="${esc(m.username)}">ویرایش</button>${m.role !== 'owner' ? `<button class="btn small" data-reset="${esc(m.username)}">رمز جدید</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
  ${det.length ? `<datalist id="detList">${det.map(d => `<option value="${esc(d.code)}">${esc(d.name)}</option>`).join('')}</datalist>` : ''}`;
  const showTemp = (u, temp) => modal(`<h3>رمز اولیهٔ ${esc(u.name)}</h3><p>این رمز فقط همین یک بار نمایش داده می‌شود. به خود شخص تحویل دهید؛ در اولین ورود باید عوضش کند.</p>
    <div class="cred"><span>نام کاربری</span><b dir="ltr">${esc(u.username)}</b><span>رمز</span><b dir="ltr">${esc(temp)}</b></div><div class="row end"><button class="btn" id="cp">کپی</button><button class="btn primary" data-x>بستم</button></div>`, d => {
    d.querySelector('[data-x]').onclick = () => d.close();
    d.querySelector('#cp').onclick = () => navigator.clipboard?.writeText(`${u.username} / ${temp}`).then(() => toast('کپی شد.', 'ok'), () => toast('کپی نشد؛ دستی یادداشت کنید.', 'bad'));
  });
  const edit = m => modal(`<h3>${m ? 'ویرایش عضو' : 'عضو جدید'}</h3><div class="grid2">
    <label>نام<input id="mn" value="${esc(m?.name || '')}"></label>
    <label>نام کاربری (انگلیسی)<input id="mu" dir="ltr" value="${esc(m?.username || '')}" ${m ? 'disabled' : ''}></label>
    <label>نقش<select id="mr" ${m?.role === 'owner' ? 'disabled' : ''}><option value="custodian">تنخواه‌دار</option><option value="accountant">حسابدار</option>${m?.role === 'owner' ? '<option value="owner" selected>مدیر</option>' : ''}</select></label>
    <label>تفصیلی سپیدار<input id="md" dir="ltr" list="detList" value="${esc(m?.detailCode || '')}"></label>
    <label class="tog"><input type="checkbox" id="ma" ${m?.active === false ? '' : 'checked'} ${m?.role === 'owner' ? 'disabled' : ''}> فعال</label></div>
    <div class="row end"><button class="btn ghost" data-x>انصراف</button><button class="btn primary" id="ms">ذخیره</button></div>`, d => {
    if (m && m.role !== 'owner') d.querySelector('#mr').value = m.role;
    d.querySelector('#md').onchange = e => { const hit = det.find(x => x.code === e.target.value.trim()); if (hit && !d.querySelector('#mn').value) d.querySelector('#mn').value = hit.name; };
    d.querySelector('[data-x]').onclick = () => d.close();
    d.querySelector('#ms').onclick = async () => {
      const name = d.querySelector('#mn').value.trim(), username = (m?.username || d.querySelector('#mu').value).trim().toLowerCase();
      if (!name) return toast('نام لازم است.', 'bad');
      try {
        const r = await saveMember({ username, name, role: m?.role === 'owner' ? 'owner' : d.querySelector('#mr').value, detailCode: d.querySelector('#md').value.trim(), active: m?.role === 'owner' || d.querySelector('#ma').checked });
        d.close(); toast('ذخیره شد.', 'ok'); if (r.tempPassword) showTemp(r.user, r.tempPassword);
      } catch (e) { toast(e.message, 'bad'); }
    };
  });
  $('#addM').onclick = () => edit(null);
  $$('[data-edit]').forEach(b => b.onclick = () => edit(state.members.find(m => m.username === b.dataset.edit)));
  $$('[data-reset]').forEach(b => b.onclick = async () => {
    const m = state.members.find(x => x.username === b.dataset.reset);
    if (!await confirmBox(`برای ${m.name} رمز جدید ساخته شود؟ رمز قبلی دیگر کار نمی‌کند.`, 'ساخت رمز جدید')) return;
    try { const r = await saveMember({ ...m, resetPassword: true }); showTemp(r.user, r.tempPassword); } catch (e) { toast(e.message, 'bad'); }
  });
  const q = $('#mq'); q.oninput = () => { ui.memberQ = q.value; const w = q.value.trim(); $$('#mT tbody tr').forEach(tr => { tr.hidden = Boolean(w) && !tr.dataset.s.includes(w); }); }; q.oninput();
}
