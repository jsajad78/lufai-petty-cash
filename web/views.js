// Non-chat screens: expenses, covers & review, archive, charges, rules, members.
import { state, upload, call } from './store.js';
import { ui, $, $$, esc, ltrCodes, me, role, can, ROLE_NAME, activeFundId, fundData, memberName, custodians, fm, fmPlain, toRial, unitLabel,
  check, toast, modal, confirmBox, chip, fileThumb, hydrateThumbs, openFile, catName, todayJ, prettyJ } from './core.js';
import { saveExpense, deleteExpense, restoreExpense, decideCover, setVoucherNo, markPosted, recordCharge, saveSettings, saveMember, importAccounts } from './actions.js';
import { METHODS, STATUS, buildVoucher, topUpAmount } from './rules.js';
import { parseJ } from './jalali.js';
import { exportVoucher, exportCover, readChartFile, inspectSepidarTemplate } from './export.js';
import { printCover } from './print.js';
import { go, openCoverCard } from './chat.js';

const fundPicker = () => can('allFunds') && custodians().length ? `<label class="fund-pick">تنخواه<select id="fundSel">${custodians().map(m => `<option value="${esc(m.id)}" ${m.id === activeFundId() ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : '';
const wireFund = () => { const s = $('#fundSel'); if (s) s.onchange = () => { ui.fund = s.value; go(ui.view); }; };
const thumbs = root => { hydrateThumbs(root); root.querySelectorAll('.thumb[data-fid]').forEach(b => { if (b.dataset.fid) b.onclick = () => openFile(b.dataset.fid, b.title, b.querySelector('img') ? 'image/jpeg' : 'application/pdf'); }); };
const empty = t => `<div class="empty"><img src="brand/lufai-official.webp" alt=""><p>${esc(t)}</p></div>`;
const coverChip = c => c.posted ? '<span class="chip good">ثبت در سپیدار اعلام شده</span>' : c.status === 'approved' ? '<span class="chip good">سند پیشنهادی تأییدشده</span>' : c.status === 'rejected' ? '<span class="chip bad">رد کامل بدون سند مالی</span>' : chip(c.status);

// ---------- expenses ----------
export function renderExpenses(view) {
  const fid = activeFundId();
  if (!fid) { view.innerHTML = empty('هنوز تنخواه‌داری تعریف نشده.'); return; }
  const fd = fundData(fid), f = ui.filter;
  const trash = (state.trash || []).filter(e => e.custodian === fid);
  const list = fd.expenses.filter(e => (!f.status || e.status === f.status) && (!f.q || (e.description + e.vendor + e.amount).includes(f.q))).sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created));
  view.innerHTML = `<header class="vh"><div><h1>هزینه‌ها</h1><p>${esc(memberName(fid))} · ${list.length.toLocaleString('fa-IR')} قلم</p></div>${fundPicker()}</header>
  <div class="toolbar"><input id="q" type="search" placeholder="جستجو در شرح، فروشنده یا مبلغ" value="${esc(f.q)}">
    <select id="st"><option value="">همهٔ وضعیت‌ها</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    ${can('expense') ? '<button class="btn primary" id="newExp">هزینهٔ جدید با دستیار</button>' : ''}</div>
  ${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>تاریخ</th><th>شرح</th><th>سرفصل</th><th>روش</th><th>مدارک</th><th class="num">مبلغ</th><th>وضعیت</th></tr></thead><tbody>
  ${list.map(e => `<tr class="click" data-exp="${esc(e.id)}"><td>${esc(e.date)}</td><td>${esc(e.description)}${e.warns?.length ? ' <span class="dot warn" title="' + esc(e.warns.join(' | ')) + '"></span>' : ''}</td><td>${esc(catName(e.categoryId))}</td><td>${esc(METHODS[e.method] || '')}${e.paymentSource === 'personal' ? '<small class="warn-t"> · وجه شخصی</small>' : ''}</td><td>${(e.invoices?.length || 0) + (e.slips?.length || 0) ? `${(e.invoices?.length || 0).toLocaleString('fa-IR')} فاکتور · ${(e.slips?.length || 0).toLocaleString('fa-IR')} فیش` : '—'}</td><td class="num">${esc(fm(e.amount))}</td><td>${chip(e.status)}</td></tr>`).join('')}</tbody></table></div>` : empty('هزینه‌ای با این فیلتر نیست.')}
  ${trash.length ? `<details class="panel"><summary>هزینه‌های حذف‌شده · ${trash.length.toLocaleString('fa-IR')} قلم</summary><p class="muted">ردیف از هزینه‌های جاری حذف شده؛ سابقه و مدارک برای بازیابی نگهداری می‌شود.</p><div class="table-wrap"><table><thead><tr><th>تاریخ</th><th>شرح</th><th>مبلغ</th><th>دلیل حذف</th><th></th></tr></thead><tbody>${trash.map(e => `<tr><td>${esc(e.date)}</td><td>${esc(e.description)}</td><td>${esc(fm(e.amount))}</td><td>${esc(e.reason)}</td><td>${can('expense') ? `<button class="btn small" data-restore="${esc(e.id)}">بازیابی</button>` : ''}</td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
  wireFund();
  $('#q').oninput = e => { f.q = e.target.value; clearTimeout(ui.qt); ui.qt = setTimeout(() => go('expenses'), 300); };
  $('#st').onchange = e => { f.status = e.target.value; go('expenses'); };
  $('#newExp')?.addEventListener('click', () => go('agent'));
  $$('[data-exp]', view).forEach(r => r.onclick = () => openExpense(r.dataset.exp));
  $$('[data-restore]', view).forEach(b => b.onclick = async () => {
    const e = trash.find(x => x.id === b.dataset.restore);
    if (!await confirmBox(`هزینهٔ «${e.description}» به مبلغ ${fm(e.amount)} بازیابی شود؟`, 'بازیابی هزینه')) return;
    b.disabled = true;
    try { await restoreExpense(e.id); toast('هزینه بازیابی و با قوانین فعلی بررسی شد.', 'ok'); } catch (err) { b.disabled = false; toast(err.message, 'bad'); }
  });
}

export function openExpense(id) {
  const e = state.expenses.find(x => x.id === id); if (!e) return;
  const editable = can('expense') && ['needs_docs', 'ready', 'returned'].includes(e.status) && (role() !== 'custodian' || e.custodian === me().id);
  const editRequestId='edit-'+crypto.randomUUID();
  const draft = { ...e, expectedUpdated: e.updated, paymentSource: e.paymentSource || 'petty_cash', invoices: [...(e.invoices || [])], slips: [...(e.slips || [])] };
  const draw = d => {
    const r = check(e.custodian, draft);
    d.querySelector('#modal-body').innerHTML = `<div class="mh"><h3>${esc(e.description)}</h3>${chip(e.status)}</div>
    ${editable ? `<div class="grid2">
      <label>مبلغ (${unitLabel()})<input data-f="amount" inputmode="numeric" value="${esc(fmPlain(draft.amount))}"></label>
      <label>تاریخ<input data-f="date" dir="ltr" value="${esc(draft.date)}"></label>
      <label class="span2">شرح<input data-f="description" value="${esc(draft.description)}"></label>
      <label>سرفصل<select data-f="categoryId">${state.categories.filter(c => c.active !== false).map(c => `<option value="${esc(c.id)}" ${c.id === draft.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>روش<select data-f="method">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}" ${k === draft.method ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>منبع وجه<select data-f="paymentSource"><option value="petty_cash" ${draft.paymentSource !== 'personal' ? 'selected' : ''}>از تنخواه شرکت</option><option value="personal" ${draft.paymentSource === 'personal' ? 'selected' : ''}>از پول شخصی</option></select></label>
      <label>فروشنده<input data-f="vendor" value="${esc(draft.vendor || '')}"></label><label>شماره فاکتور<input data-f="invoiceNo" value="${esc(draft.invoiceNo || '')}"></label></div>`
    : `<dl class="kv"><dt>تنخواه</dt><dd>${esc(memberName(e.custodian))}</dd><dt>مبلغ</dt><dd>${esc(fm(e.amount))}</dd><dt>تاریخ</dt><dd>${esc(prettyJ(e.date))}</dd><dt>سرفصل</dt><dd>${esc(catName(e.categoryId))} <small>(${esc(state.categories.find(c => c.id === e.categoryId)?.code || '')})</small></dd><dt>روش</dt><dd>${esc(METHODS[e.method] || '')}</dd>${e.vendor ? `<dt>فروشنده</dt><dd>${esc(e.vendor)}</dd>` : ''}${e.note ? `<dt>یادداشت</dt><dd>${esc(e.note)}</dd>` : ''}</dl>`}
    <h4>مدارک</h4><div class="atts">${[...draft.invoices.map(f => ({ ...f, kind: 'invoice' })), ...draft.slips.map(f => ({ ...f, kind: 'slip' }))].map(f => fileThumb(f)).join('') || '<p class="muted">مدرکی پیوست نشده.</p>'}</div>
    ${editable ? `<div class="row"><label class="btn small ghost">+ فاکتور<input type="file" accept="image/*,application/pdf" hidden data-up="invoices"></label><label class="btn small ghost">+ فیش پرداخت<input type="file" accept="image/*,application/pdf" hidden data-up="slips"></label></div>` : ''}
    <div class="checks">${r.blocks.map(w => `<p class="bad-t">${esc(w)}</p>`).join('')}${r.missing.length ? `<p class="warn-t">کمبود: ${esc(r.missing.join('، '))}</p>` : ''}${r.warns.map(w => `<p class="warn-t">! ${esc(w)}</p>`).join('')}</div>
    <details><summary>سابقهٔ تغییرات</summary><ul class="hist">${(e.history || []).map(h => `<li>${esc(h.action)} · ${esc(h.byName || '')} · ${esc(new Date(h.at).toLocaleString('fa-IR'))}</li>`).join('')}</ul></details>
    <div class="row end">${editable ? '<button class="btn ghost danger" data-act="delete">حذف ردیف</button><button class="btn primary" data-act="save">ذخیره</button>' : ''}<button class="btn ghost" data-act="close">بستن</button></div>`;
    thumbs(d);
    // Editing a field and pressing a button at once: redraw after the press so the click is not lost.
    const body = d.querySelector('#modal-body'); let pressing = false, stale = false;
    body.onpointerdown = ev => { pressing = Boolean(ev.target.closest('[data-act]')); };
    body.onpointerup = () => setTimeout(() => { pressing = false; if (stale && d.open && body.querySelector('[data-act="save"]:not(:disabled)')) { stale = false; draw(d); } });
    d.querySelectorAll('[data-f]').forEach(i => i.onchange = () => { const k = i.dataset.f; draft[k] = k === 'amount' ? toRial(i.value) : k === 'date' ? (parseJ(i.value) || i.value) : i.value; if (pressing) { stale = true; return; } draw(d); });
    d.querySelectorAll('[data-up]').forEach(i => i.onchange = async () => { try { for (const f of i.files) draft[i.dataset.up].push({ ...(await upload(f)), kind: i.dataset.up === 'slips' ? 'slip' : 'invoice' }); draw(d); } catch (err) { toast(err.message, 'bad'); } });
    d.querySelector('[data-act="close"]').onclick = () => d.close();
    d.querySelector('[data-act="save"]')?.addEventListener('click', async ev => { ev.currentTarget.disabled = true; try { await saveExpense(draft, e.custodian, editRequestId); d.close(); toast('ذخیره شد.', 'ok'); } catch (err) { d.querySelector('[data-act="save"]').disabled = false; toast(err.message, 'bad'); } });
    d.querySelector('[data-act="delete"]')?.addEventListener('click', () => {
      modal(`<h3>حذف ردیف هزینه</h3><p>${esc(e.description)} · ${esc(fm(e.amount))}</p><p class="muted">هزینه از فهرست جاری و مانده کنار گذاشته می‌شود و از بخش حذف‌شده‌ها قابل بازیابی است.</p><label>دلیل حذف<textarea id="deleteWhy" maxlength="300" rows="3"></textarea></label><div class="row end"><button class="btn ghost" data-x>انصراف</button><button class="btn danger" id="deleteConfirm">حذف هزینه</button></div>`, dlg => {
        dlg.querySelector('[data-x]').onclick = () => dlg.close();
        dlg.querySelector('#deleteConfirm').onclick = async ev => {
          const reason = dlg.querySelector('#deleteWhy').value.trim(); if (!reason) return toast('دلیل حذف را بنویسید.', 'bad');
          ev.currentTarget.disabled = true;
          try { await deleteExpense(e.id, e.updated, reason); dlg.close(); toast('ردیف حذف شد؛ امکان بازیابی وجود دارد.', 'ok'); } catch (err) { dlg.querySelector('#deleteConfirm').disabled = false; toast(err.message, 'bad'); }
        };
      });
    });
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
      <span class="ct-h"><b>${esc(c.no)}</b>${coverChip(c)}</span><span>${esc(c.snapshot?.custodian?.name || memberName(c.custodian))}</span>
      <span class="ct-amt">${esc(fm(c.total))}</span><small>${esc(c.from)} تا ${esc(c.to)} · ${c.items.length.toLocaleString('fa-IR')} قلم</small></button>`).join('')}</div>` : empty('هنوز روکشی ارسال نشده.')}`;
  $('#newCover')?.addEventListener('click', openCoverCard);
  $$('[data-cover]', view).forEach(b => b.onclick = () => { ui.coverId = b.dataset.cover; go('covers'); });
}

function voucherBody(v, posted = false) {
  if (!v.lines.length && v.total === 0 && v.rejectedPersonal > 0) return `<h3>رد کامل پرداخت‌های شخصی؛ بدون سند مالی</h3><p>${esc(fm(v.rejectedPersonal))} پرداخت شخصی رد می‌شود. بدهی شرکت و سند حسابداری ایجاد نمی‌شود؛ تصمیم و مدارک روکش در بایگانی می‌ماند.</p>`;
  return `<h3>${posted ? 'سند با اعلام ثبت در سپیدار' : 'سند پیشنهادی حسابداری'}</h3>
    <div class="table-wrap"><table><thead><tr><th>کد معین</th><th>تفصیلی</th><th>شرح</th><th class="num">بدهکار (ریال)</th><th class="num">بستانکار (ریال)</th></tr></thead><tbody>
    ${v.lines.map(l => `<tr><td>${esc(l.code)}</td><td>${esc(l.detail)}</td><td>${esc(ltrCodes(l.desc))}</td><td class="num">${l.debit ? l.debit.toLocaleString('fa-IR') : ''}</td><td class="num">${l.credit ? l.credit.toLocaleString('fa-IR') : ''}</td></tr>`).join('')}
    <tr class="tot"><td colspan="3">جمع</td><td class="num">${v.lines.reduce((s, l) => s + l.debit, 0).toLocaleString('fa-IR')}</td><td class="num">${v.lines.reduce((s, l) => s + l.credit, 0).toLocaleString('fa-IR')}</td></tr></tbody></table></div>
    ${(v.problems || []).length ? `<p class="warn-t">${esc(v.problems.join(' | '))}</p>` : ''}
    ${v.rejectedPetty ? `<p class="warn-t">${esc(fm(v.rejectedPetty))} پرداخت ردشده از تنخواه، با بدهکار شدن مطالبات از تنخواه‌دار و بستانکار شدن تنخواه در سند پیشنهاد می‌شود. ماندهٔ نقد با رد هزینه زیاد نمی‌شود.</p>` : ''}
    ${v.rejectedPersonal ? `<p class="muted">${esc(fm(v.rejectedPersonal))} پرداخت شخصی ردشده، بدهی شرکت ایجاد نمی‌کند.</p>` : ''}
    <p class="muted">${posted ? 'ثبت در سپیدار بر اساس اعلام حسابدار ثبت شده است.' : 'پس از دریافت فایل، سند باید در سپیدار وارد و کنترل شود. خروجی گرفتن به معنی ثبت سند نیست.'}</p>`;
}

function renderCover(view, id) {
  const c = state.covers.find(x => x.id === id);
  if (!c || (!can('allFunds') && c.custodian !== me().id)) { ui.coverId = null; return renderCovers(view); }
  const items = c.snapshot?.items || state.expenses.filter(e => c.items.includes(e.id));
  const reviewing = can('review') && c.status === 'submitted';
  ui.decisions ||= {}; ui.decisions[id] ||= { ...(c.decisions || {}) };
  const dec = ui.decisions[id];
  const custodian = reviewing ? state.members.find(m => m.id === c.custodian) : c.snapshot?.custodian || state.members.find(m => m.id === c.custodian);
  const categories = reviewing ? state.categories : c.snapshot?.categories || state.categories;
  const settings = reviewing ? state.settings : c.snapshot?.settings || state.settings;
  const getPreview = () => buildVoucher({ ...c, decisions: dec }, items, categories, settings, custodian, { accounts: state.coa, details: state.details });
  const preview = getPreview();
  const allPersonalRejected = p => p.lines.length === 0 && p.total === 0 && p.rejectedPersonal > 0 && p.rejectedPersonal === c.total && items.every(e => e.paymentSource === 'personal' && dec[e.id]?.status === 'rejected');
  const canApprove = p => p.balanced && !(p.problems || []).length && ((p.lines.length > 0 && p.lines.some(l => l.debit > 0)) || allPersonalRejected(p));
  const v = c.voucher || (reviewing ? preview : null);
  view.innerHTML = `<header class="vh"><div><button class="link" id="back">← همهٔ روکش‌ها</button><h1>روکش ${esc(ltrCodes(c.no))}</h1>
    <p>${esc(custodian?.name || memberName(c.custodian))} · ${esc(c.from)} تا ${esc(c.to)} · ارسال ${esc(c.submittedDate || '')}</p></div>${coverChip(c)}</header>
  ${c.status === 'returned' ? `<div class="alert warn">برگشت خورده: ${esc(c.reason || '')}</div>` : ''}
  ${!c.snapshot?.items ? '<div class="alert warn">این روکش قدیمی فاقد تصویر ثابت زمان ارسال است؛ جزئیات از اطلاعات فعلی بازیابی شده است.</div>' : ''}
  <div class="review">${items.map(e => { const d = dec[e.id] || {}; const cat = categories.find(x => x.id === (d.categoryId || e.categoryId));
    return `<article class="ri ${d.status === 'rejected' ? 'rej' : ''}"><div class="ri-docs">${[...(e.invoices || []).map(f => ({ ...f, kind: 'invoice' })), ...(e.slips || []).map(f => ({ ...f, kind: 'slip' }))].map(f => fileThumb(f)).join('') || '<span class="nodoc">بدون مدرک' + (cat?.exempt ? ' (معاف)' : '') + '</span>'}</div>
    <div class="ri-body"><b>${esc(e.description)}</b><small>${esc(e.date)} · ${esc(METHODS[e.method] || '')} · ${e.paymentSource === 'personal' ? 'وجه شخصی' : 'از تنخواه'}${e.vendor ? ' · ' + esc(e.vendor) : ''}</small>
      ${e.warns?.length ? `<small class="warn-t">${esc(e.warns.join(' | '))}</small>` : ''}
      ${reviewing ? `<div class="ri-ctl"><label>سرفصل<select data-cat="${esc(e.id)}">${categories.filter(x => x.active !== false).map(x => `<option value="${esc(x.id)}" ${x.id === cat?.id ? 'selected' : ''}>${esc(x.name)} · ${esc(x.code)}</option>`).join('')}</select></label>
        <label>معین این قلم<input data-code="${esc(e.id)}" dir="ltr" list="reviewCoa" value="${esc(d.accountCode ?? e.accountCode ?? cat?.code ?? '')}"></label>
        <label>تفصیلی / مرکز هزینه این قلم<input data-detail="${esc(e.id)}" dir="ltr" list="reviewDetails" value="${esc(d.detailCode ?? e.detailCode ?? cat?.detail ?? '')}"></label>
        <label class="tog"><input type="checkbox" data-rej="${esc(e.id)}" ${d.status === 'rejected' ? 'checked' : ''}> ${e.paymentSource === 'personal' ? 'رد؛ بدون بدهی شرکت' : 'رد؛ انتقال به مطالبات از تنخواه‌دار'}</label>
        ${d.status === 'rejected' ? `<input data-why="${esc(e.id)}" placeholder="دلیل رد" value="${esc(d.reason || '')}">` : ''}</div>` : `<small>${esc(cat?.name || '')} · ${esc(d.accountCode || e.accountCode || cat?.code || '')} · ${esc(d.detailCode ?? e.detailCode ?? cat?.detail ?? '')}${d.status === 'rejected' ? ' · <b class="bad-t">رد: ' + esc(d.reason || '') + '</b>' : ''}</small>`}
    </div><div class="ri-amt">${esc(fm(e.amount))}</div></article>`; }).join('')}</div>
  ${reviewing ? `<datalist id="reviewCoa">${state.coa.map(a => `<option value="${esc(a.code)}">${esc(a.name)}</option>`).join('')}</datalist><datalist id="reviewDetails">${state.details.map(a => `<option value="${esc(a.code)}">${esc(a.name)}</option>`).join('')}</datalist>` : ''}
  ${v ? `<section class="voucher" id="voucherPreview">${voucherBody(v, c.posted)}</section>` : ''}
  <div class="row end sticky-actions">
    ${reviewing ? `<button class="btn ghost" id="ret">برگشت برای اصلاح</button><button class="btn primary" id="ok" ${canApprove(preview) ? '' : 'disabled'}>${allPersonalRejected(preview) ? 'ثبت رد کامل بدون سند مالی' : 'تأیید روکش و سند پیشنهادی'}</button>` : ''}
    ${c.status === 'approved' && can('review') ? `<label class="inline">شماره سند سپیدار<input id="vno" dir="ltr" inputmode="numeric" value="${esc(c.voucher?.no || '')}" size="8" ${c.posted ? 'readonly' : ''}></label>${!c.posted ? '<button class="btn" id="saveNo">ثبت شماره</button>' : ''}<button class="btn primary" id="xls">خروجی سپیدار (.xls)</button>${!c.posted ? `<button class="btn" id="posted" ${c.voucher?.no ? '' : 'disabled'}>اعلام ثبت واقعی در سپیدار</button>` : ''}` : ''}
    <button class="btn ghost" id="xc">اکسل روکش</button><button class="btn" id="printCover">چاپ روکش و ضمائم</button></div>`;
  thumbs(view);
  $('#back').onclick = () => { ui.coverId = null; go('covers'); };
  const updatePreview = () => { const p = getPreview(); $('#voucherPreview').innerHTML = voucherBody(p); $('#ok').disabled = !canApprove(p); $('#ok').textContent = allPersonalRejected(p) ? 'ثبت رد کامل بدون سند مالی' : 'تأیید روکش و سند پیشنهادی'; };
  $$('[data-cat]').forEach(s => s.onchange = () => { const cat = categories.find(x => x.id === s.value); dec[s.dataset.cat] = { ...dec[s.dataset.cat], categoryId: s.value, accountCode: cat?.code || '', detailCode: cat?.detail || '' }; go('covers'); });
  $$('[data-rej]').forEach(s => s.onchange = () => { dec[s.dataset.rej] = { ...dec[s.dataset.rej], status: s.checked ? 'rejected' : 'approved' }; go('covers'); });
  $$('[data-why]').forEach(s => s.onchange = () => { dec[s.dataset.why].reason = s.value; });
  $$('[data-code]').forEach(s => s.oninput = () => { dec[s.dataset.code] = { ...dec[s.dataset.code], accountCode: s.value.trim() }; updatePreview(); });
  $$('[data-detail]').forEach(s => s.oninput = () => { dec[s.dataset.detail] = { ...dec[s.dataset.detail], detailCode: s.value.trim() }; updatePreview(); });
  $('#ok')?.addEventListener('click', async () => {
    const currentPreview = getPreview();
    if (!canApprove(currentPreview)) return toast(currentPreview.problems?.[0] || 'سند معتبر نیست.', 'bad');
    if (Object.values(dec).some(d => d.status === 'rejected' && !d.reason)) return toast('برای هر قلم ردشده دلیل بنویسید.', 'bad');
    const rejectAll = allPersonalRejected(currentPreview);
    if (!await confirmBox(rejectAll ? `تمام پرداخت‌های شخصی روکش ${ltrCodes(c.no)} به مبلغ ${fm(c.total)} رد شود؟ سند مالی و بدهی شرکت ایجاد نمی‌شود؛ مدارک حفظ می‌شوند.` : `روکش ${ltrCodes(c.no)} تأیید و سند پیشنهادی با جمع ${fm(currentPreview.journalTotal ?? currentPreview.total)} ذخیره شود؟`, rejectAll ? 'ثبت رد کامل' : 'تأیید روکش')) return;
    $('#ok').disabled = true;
    try { await decideCover(id, dec, 'approve'); delete ui.decisions[id]; toast(rejectAll ? 'روکش بدون ایجاد سند مالی، رد و بایگانی شد.' : 'روکش و سند پیشنهادی تأیید شد.', 'ok'); } catch (e) { $('#ok').disabled = false; toast(e.message, 'bad'); }
  });
  $('#ret')?.addEventListener('click', () => modal(`<h3>برگشت روکش برای اصلاح</h3><label>دلیل<textarea id="why" rows="3"></textarea></label><div class="row end"><button class="btn ghost" data-x>انصراف</button><button class="btn primary" id="doRet">برگشت</button></div>`, d => {
    d.querySelector('[data-x]').onclick = () => d.close();
    d.querySelector('#doRet').onclick = async () => { const why = d.querySelector('#why').value.trim(); if (!why) return toast('دلیل را بنویسید.', 'bad'); d.close(); try { await decideCover(id, dec, 'return', why); toast('روکش برگشت خورد.'); } catch (e) { toast(e.message, 'bad'); } };
  }));
  $('#saveNo')?.addEventListener('click', async ev => { ev.currentTarget.disabled = true; try { await setVoucherNo(id, $('#vno').value.trim()); toast('شماره سند ثبت شد.', 'ok'); } catch (e) { $('#saveNo').disabled = false; toast(e.message, 'bad'); } });
  $('#xls')?.addEventListener('click', () => exportVoucher(state.covers.find(x => x.id === id)));
  $('#posted')?.addEventListener('click', async () => {
    const current = state.covers.find(x => x.id === id);
    if (!await confirmBox(`آیا سند شمارهٔ ${current.voucher.no} واقعاً در سپیدار وارد شده و تاریخ، تفصیلی‌ها و جمع آن را کنترل کرده‌اید؟ با تأیید، شمارهٔ سند قفل می‌شود.`, 'ثبت انجام شده است')) return;
    $('#posted').disabled = true;
    try { await markPosted(id); toast('اعلام ثبت در سپیدار ذخیره شد.', 'ok'); } catch (err) { $('#posted').disabled = false; toast(err.message, 'bad'); }
  });
  $('#xc').onclick = () => exportCover(c);
  $('#printCover').onclick = () => printCover(c);
}

// ---------- archive ----------
export function renderArchive(view) {
  const q = ui.archiveQ || '';
  const mine = c => can('allFunds') || c.custodian === me().id;
  const list = state.covers.filter(c => mine(c) && c.status !== 'submitted').filter(c => !q || (c.no + memberName(c.custodian) + c.from + c.to + (c.voucher?.no || '')).includes(q)).sort((a, b) => b.to.localeCompare(a.to));
  const files = c => (c.snapshot?.items || state.expenses.filter(e => c.items.includes(e.id))).reduce((n, e) => n + (e.invoices?.length || 0) + (e.slips?.length || 0), 0);
  view.innerHTML = `<header class="vh"><div><h1>بایگانی روکش‌ها و ضمائم</h1><p>هر روکش با اقلام، فاکتورها، فیش‌ها، سند و سابقهٔ تأیید</p></div></header>
  <div class="toolbar"><input id="aq" type="search" placeholder="جستجو: شماره روکش، نام، تاریخ یا شماره سند" value="${esc(q)}"></div>
  ${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>روکش</th><th>تنخواه‌دار</th><th>بازه</th><th>اقلام</th><th>ضمائم</th><th class="num">مبلغ</th><th>سند سپیدار</th><th>وضعیت</th></tr></thead><tbody>
  ${list.map(c => `<tr class="click" data-cover="${esc(c.id)}"><td>${esc(c.no)}</td><td>${esc(c.snapshot?.custodian?.name || memberName(c.custodian))}</td><td>${esc(c.from)} – ${esc(c.to)}</td><td>${c.items.length.toLocaleString('fa-IR')}</td><td>${files(c).toLocaleString('fa-IR')}</td><td class="num">${esc(fm(c.total))}</td><td>${esc(c.voucher?.no || '—')}</td><td>${coverChip(c)}</td></tr>`).join('')}</tbody></table></div>` : empty('بایگانی خالی است؛ روکش‌های تأییدشده و برگشتی اینجا می‌آیند.')}`;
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
  const chargeRequestIds = ui.chargeRequestIds ||= {};
  $('#chQ')?.addEventListener('input', e => { ui.chargeQ = e.target.value; filterCharges(); });
  filterCharges();
  $('#chf')?.addEventListener('submit', async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const date = parseJ(f.get('date')); if (!date) return toast('تاریخ نامعتبر است.', 'bad');
    const button = e.submitter || e.target.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    const requestId = chargeRequestIds[fid] ||= 'charge-' + crypto.randomUUID();
    try { await recordCharge(fid, toRial(f.get('amount')), { date, method: f.get('method'), reference: f.get('reference'), note: f.get('note'), requestId }); delete chargeRequestIds[fid]; toast('شارژ ثبت شد.', 'ok'); }
    catch (err) { if (err.serverResponse && !err.uncertain) delete chargeRequestIds[fid]; toast(err.message, 'bad'); }
    finally { button.disabled = false; }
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
  const s = ui.settingsDraft || state.settings, cats = ui.catDraft || (ui.catDraft = state.categories.map(c => ({ ...c })));
  const tom = v => fmPlain(v);
  const coaOpts = state.coa.filter(a => /^6/.test(a.code));
  view.innerHTML = `<header class="vh"><div><h1>قوانین تنخواه و کدینگ</h1><p>${state.settings.rulesConfirmed ? `فعال از ${esc(state.settings.rulesDate || '')} · ${esc(memberName(state.settings.rulesBy))}` : 'برای شروع، نام شرکت، سقف‌ها و کدینگ را بررسی و قوانین را فعال کنید.'}</p></div>${state.settings.rulesConfirmed ? '<span class="chip good">قوانین فعال</span>' : '<span class="chip warn">در انتظار تأیید</span>'}</header>
  <form id="rf" class="panel"><h3>قوانین</h3><div class="grid3">
    <label>نام شرکت<input name="company" value="${esc(s.company)}"></label>
    <label>سقف تنخواه هر نفر (${unitLabel()})<input name="ceiling" inputmode="numeric" value="${esc(tom(s.ceiling))}"></label>
    <label>حد بدون فاکتور (${unitLabel()})<input name="noInvoiceLimit" inputmode="numeric" value="${esc(tom(s.noInvoiceLimit))}"></label>
    <label>سقف هر قلم (${unitLabel()}، خالی=ندارد)<input name="maxSingle" inputmode="numeric" value="${s.maxSingle ? esc(tom(s.maxSingle)) : ''}"></label>
    <label>حداکثر عمر هزینه (روز)<input name="maxAgeDays" inputmode="numeric" value="${esc(s.maxAgeDays)}"></label>
    <label>معین تنخواه‌گردان<input name="pettyCode" dir="ltr" value="${esc(s.pettyCode)}" list="coaAll"></label>
    <label>معین بدهی بابت پرداخت شخصی<input name="payableCode" dir="ltr" value="${esc(s.payableCode || '')}" list="coaAll"><small class="muted">برای هزینهٔ تأییدشده‌ای که از پول شخصی پرداخت شده است.</small></label>
    <label>معین مطالبات از تنخواه‌دار<input name="receivableCode" dir="ltr" value="${esc(s.receivableCode || '')}" list="coaAll"><small class="muted">برای پرداخت ردشده‌ای که از تنخواه شرکت انجام شده است.</small></label>
    <label class="tog span2"><input type="checkbox" name="slipRequired" ${s.slipRequired ? 'checked' : ''}> برای پرداخت کارتی/انتقالی بالای حد، فیش پرداخت هم اجباری باشد</label></div></form>
  <section class="panel"><div class="row between"><h3>سرفصل‌های هزینهٔ تنخواه</h3><span class="row"><label class="btn small ghost">ورود کدینگ سپیدار (xls)<input type="file" id="coaFile" accept=".xls,.xlsx" hidden></label><button class="btn small" id="addCat">+ سرفصل</button></span></div>
    <p class="muted">${state.coa.length ? `کدینگ سپیدار: ${state.coa.length.toLocaleString('fa-IR')} معین بارگذاری شده.` : 'کدینگ سپیدار بارگذاری نشده.'} «معاف» یعنی بدون هیچ مدرکی پذیرفته می‌شود (مثل نان و بنزین). کلیدواژه‌ها به دستیار برای دسته‌بندی کمک می‌کند.</p>
    <div class="table-wrap"><table class="cats"><thead><tr><th>عنوان</th><th>کد معین</th><th>تفصیلی/مرکز هزینه</th><th>معاف</th><th>کلیدواژه‌ها</th><th>فعال</th></tr></thead><tbody>
    ${cats.map((c, i) => `<tr><td><input data-c="${i}" data-k="name" value="${esc(c.name)}"></td><td><input data-c="${i}" data-k="code" dir="ltr" list="coa6" value="${esc(c.code)}" size="8"><small class="coa-n">${esc(state.coa.find(a => a.code === c.code)?.name || (state.coa.length && c.code ? '⚠ در کدینگ نیست' : ''))}</small></td>
      <td><input data-c="${i}" data-k="detail" dir="ltr" value="${esc(c.detail || '')}" size="6"></td><td><input type="checkbox" data-c="${i}" data-k="exempt" ${c.exempt ? 'checked' : ''}></td>
      <td><input data-c="${i}" data-k="keywords" value="${esc(c.keywords || '')}"></td><td><input type="checkbox" data-c="${i}" data-k="active" ${c.active !== false ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>
    <datalist id="coa6">${coaOpts.map(a => `<option value="${esc(a.code)}">${esc(a.name)}</option>`).join('')}</datalist>
    <datalist id="coaAll">${state.coa.map(a => `<option value="${esc(a.code)}">${esc(a.name)}</option>`).join('')}</datalist></section>
  <section class="panel"><div class="row between"><h3>اتصال هوش مصنوعی</h3><button class="btn" id="aiCheck">بررسی اتصال DeepSeek</button></div><p id="aiStatus" class="muted">${state.ai ? `کلید تنظیم شده؛ مدل ${esc(state.aiModel || 'DeepSeek')}. اتصال واقعی با دکمهٔ بررسی آزموده می‌شود.` : 'کلید DeepSeek هنوز در سرور تنظیم نشده است. کلید را در بخش تنظیمات محرمانهٔ اسکریپت وارد کنید.'}</p><p class="muted">آزمون اتصال، یک درخواست کوتاه بدون اطلاعات مالی ارسال می‌کند.</p></section>
  <section class="panel"><h3>الگوی خروجی سپیدار</h3><p class="muted">خروجی سند با قالب xls قدیمی و ۱۶ ستون تهیه می‌شود. الگوی نسخهٔ مقصد را می‌توانید برای تطبیق عنوان ستون‌ها بررسی کنید.</p><label class="btn ghost">بررسی فایل الگو<input type="file" id="templateFile" accept=".xls,.xlsx" hidden></label><p class="muted" id="templateResult"></p></section>
  <p class="muted">«ذخیره بدون فعال‌سازی» ثبت هزینه را تا فعال‌سازی دوبارهٔ قوانین متوقف می‌کند.</p>
  <div class="row end sticky-actions"><button class="btn ghost" id="saveR">ذخیره بدون فعال‌سازی</button><button class="btn primary" id="confR">ذخیره و ${state.settings.rulesConfirmed ? 'به‌روزرسانی' : 'فعال‌سازی'} قوانین</button></div>`;
  $$('[data-c]').forEach(i => i.onchange = () => { const c = cats[+i.dataset.c]; c[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value.trim(); if (i.dataset.k === 'code') i.parentElement.querySelector('.coa-n').textContent = state.coa.find(a => a.code === c.code)?.name || (c.code ? 'در کدینگ نیست' : ''); });
  $('#addCat').onclick = () => { ui.settingsDraft = collect(); cats.push({ id: 'c' + Date.now().toString(36), name: 'سرفصل جدید', code: '', exempt: false, keywords: '', active: true }); go('settings'); };
  $('#coaFile').onchange = async e => { try {
    const accounts = await readChartFile(e.target.files[0]);
    const added = accounts.filter(a => !state.coa.some(old => old.code === a.code)).length;
    modal(`<h3>پیش‌نمایش ورود کدینگ</h3><p>${accounts.length.toLocaleString('fa-IR')} معین · ${added.toLocaleString('fa-IR')} کد جدید · ${(accounts.length - added).toLocaleString('fa-IR')} کد موجود</p><p class="muted">نام کدهای موجود به‌روزرسانی می‌شود؛ سایر کدها حفظ می‌شوند.</p><table><thead><tr><th>کد</th><th>نام</th></tr></thead><tbody>${accounts.slice(0, 12).map(a => `<tr><td>${esc(a.code)}</td><td>${esc(a.name)}</td></tr>`).join('')}</tbody></table><div class="row end"><button class="btn ghost" data-x>انصراف</button><button class="btn primary" id="importCoa">تأیید ورود کدینگ</button></div>`, dlg => {
      dlg.querySelector('[data-x]').onclick = () => dlg.close();
      dlg.querySelector('#importCoa').onclick = async ev => { ev.currentTarget.disabled = true; try { const n = await importAccounts(accounts); dlg.close(); toast(`${Number(n).toLocaleString('fa-IR')} معین وارد شد.`, 'ok'); } catch (err) { dlg.querySelector('#importCoa').disabled = false; toast(err.message, 'bad'); } };
    });
  } catch (err) { toast(err.message, 'bad'); } };
  $('#templateFile').onchange = async e => { const result = $('#templateResult'); try { const r = await inspectSepidarTemplate(e.target.files[0]); result.textContent = r.note; result.className = r.compatible ? 'good-t' : 'warn-t'; } catch (err) { toast(err.message, 'bad'); } };
  $('#aiCheck').onclick = async ev => {
    const button = ev.currentTarget, status = $('#aiStatus'); button.disabled = true; status.textContent = 'در حال بررسی اتصال…';
    try { const r = await call('aiHealth');
      const reasons = { no_key: 'کلید در سرور تنظیم نشده است.', DEEPSEEK_HTTP_401: 'کلید پذیرفته نشد.', DEEPSEEK_HTTP_402: 'اعتبار حساب API کافی نیست.', DEEPSEEK_HTTP_429: 'محدودیت درخواست سرویس؛ کمی بعد دوباره بررسی کنید.', invalid_response: 'پاسخ سرویس معتبر نبود.', provider_unavailable: 'ارتباط با سرویس برقرار نشد.' };
      status.textContent = r.ok ? `اتصال واقعی موفق بود · مدل ${r.model} · ${new Date(r.checkedAt).toLocaleString('fa-IR')}` : (reasons[r.reason] || 'آزمون اتصال موفق نبود؛ تنظیمات مدل و سرویس را بررسی کنید.');
      status.className = r.ok ? 'good-t' : 'warn-t';
    } catch (err) { status.textContent = err.message; } finally { button.disabled = false; }
  };
  const collect = () => { const f = new FormData($('#rf')); return { company: f.get('company').trim(), displayUnit: 'rial', ceiling: toRialU(f.get('ceiling'), 'rial'), noInvoiceLimit: toRialU(f.get('noInvoiceLimit'), 'rial'), maxSingle: f.get('maxSingle') ? toRialU(f.get('maxSingle'), 'rial') : 0, maxAgeDays: toRialU(f.get('maxAgeDays'), 'rial'), pettyCode: f.get('pettyCode').trim(), payableCode: f.get('payableCode').trim(), receivableCode: f.get('receivableCode').trim(), slipRequired: f.get('slipRequired') === 'on' }; };
  const validate = x => { if (!Number.isSafeInteger(x.ceiling) || x.ceiling <= 0) return 'سقف تنخواه معتبر نیست.'; if (!Number.isSafeInteger(x.noInvoiceLimit) || x.noInvoiceLimit < 0 || x.noInvoiceLimit >= x.ceiling) return 'حد بدون فاکتور باید صفر یا بیشتر و کمتر از سقف باشد.'; if (!Number.isSafeInteger(x.maxAgeDays) || x.maxAgeDays < 1 || !Number.isSafeInteger(x.maxSingle) || x.maxSingle < 0) return 'محدودیت مبلغ یا روز معتبر نیست.'; if (!x.pettyCode) return 'معین تنخواه لازم است.'; if ([x.pettyCode, x.payableCode, x.receivableCode].filter(Boolean).some(code => !state.coa.some(a => a.code === code))) return 'معین تنخواه، مطالبات یا بدهی در کدینگ وجود ندارد.'; if (cats.some(c => c.active !== false && !c.code)) return 'همهٔ سرفصل‌های فعال کد معین لازم دارند.'; if (state.coa.length && cats.some(c => c.active !== false && !state.coa.some(a => a.code === c.code))) return 'کد معین بعضی سرفصل‌ها در کدینگ سپیدار نیست.'; return ''; };
  const run = async confirm => { const x = collect(), err = validate(x); if (err && confirm) return toast(err, 'bad'); $('#saveR').disabled = $('#confR').disabled = true; try { await saveSettings(x, cats, confirm); ui.catDraft = null; ui.settingsDraft = null; go('settings'); toast(confirm ? 'قوانین فعال شد.' : 'ذخیره شد؛ برای شروع ثبت هزینه قوانین را فعال کنید.', 'ok'); } catch (e) { $('#saveR').disabled = $('#confR').disabled = false; toast(e.message, 'bad'); } };
  $('#saveR').onclick = () => run(false); $('#confR').onclick = () => run(true);
}
const toRialU = (v, u) => { const raw = String(v ?? '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٬,\s]/g, ''), n = Number(raw) * (u === 'toman' ? 10 : 1); return /^\d+$/.test(raw) && Number.isSafeInteger(n) && n >= 0 ? n : NaN; };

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
        d.close(); toast(r.notice || 'ذخیره شد.', r.notice ? 'warn' : 'ok'); if (r.tempPassword) showTemp(r.user, r.tempPassword);
      } catch (e) { toast(e.message, 'bad'); }
    };
  });
  $('#addM').onclick = () => edit(null);
  $$('[data-edit]').forEach(b => b.onclick = () => edit(state.members.find(m => m.username === b.dataset.edit)));
  $$('[data-reset]').forEach(b => b.onclick = async () => {
    const m = state.members.find(x => x.username === b.dataset.reset);
    if (!await confirmBox(`برای ${m.name} رمز جدید ساخته شود؟ رمز قبلی دیگر کار نمی‌کند.`, 'ساخت رمز جدید')) return;
    try { const r = await saveMember({ ...m, resetPassword: true }); if (r.tempPassword) showTemp(r.user, r.tempPassword); else toast(r.notice || 'درخواست قبلاً انجام شده؛ برای دریافت رمز تازه، دوباره بازنشانی کنید.', 'warn'); } catch (e) { toast(e.message, 'bad'); }
  });
  const q = $('#mq'); q.oninput = () => { ui.memberQ = q.value; const w = q.value.trim(); $$('#mT tbody tr').forEach(tr => { tr.hidden = Boolean(w) && !tr.dataset.s.includes(w); }); }; q.oninput();
}
