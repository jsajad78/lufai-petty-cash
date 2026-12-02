// The agent workspace: conversation, photo intake, draft cards the person confirms.
import { state, upload, mutate } from './store.js';
import { ui, $, $$, esc, ltrCodes, me, role, can, ROLE_NAME, activeFundId, findCustodianIn, fundData, memberName, custodians, fm, fmPlain, toRial, unitLabel,
  check, agentCtx, toast, prettyJ, todayJ, fileThumb, hydrateThumbs, openFile, catName } from './core.js';
import { think, aiReady } from './agent.js';
import { saveExpense, submitCover, coverCandidates, recordCharge, deleteExpense } from './actions.js';
import { METHODS, topUpAmount, parseAmount } from './rules.js';
import { parseJ, monthStartJ } from './jalali.js';

let pendingFiles = [], busy = false, dictation = null, listening = false;
globalThis.addEventListener?.('lufai:logout', () => {
  dictation?.abort?.(); dictation = null; listening = false; busy = false;
  pendingFiles.forEach(f => URL.revokeObjectURL(f.preview)); pendingFiles = [];
  ui.chat = []; ui.composer = '';
});
export const go = v => { ui.view = v; globalThis.dispatchEvent(new Event('lufai:render')); };

const CHIPS = {
  custodian: ['ثبت هزینه با عکس فاکتور', 'ماندهٔ تنخواهم چقدره؟', 'روکش این ماه رو ببند', 'چه هزینه‌هایی مدرک کم دارن؟'],
  accountant: ['روکش‌های در انتظار بررسی', 'ماندهٔ همهٔ تنخواه‌ها', 'شارژ تنخواه تا سقف', 'قوانین و سرفصل‌ها'],
  owner: ['ماندهٔ همهٔ تنخواه‌ها', 'روکش‌های در انتظار بررسی', 'امروز نان ۸۰۰٬۰۰۰ ریال نقدی خریدم', 'اعضا و دسترسی‌ها'],
};
const HELLO = {
  custodian: 'سلام! هزینه‌ات رو بگو یا عکس فاکتور و فیش رو بفرست؛ خودم مبلغ، تاریخ و سرفصل رو درمیارم و قبل از ثبت نشونت می‌دم.',
  accountant: 'سلام! روکش‌ها، شارژها و سرفصل‌ها اینجاست. بگو چی رو بررسی کنیم.',
  owner: 'سلام! همهٔ تنخواه‌ها زیر نظر شماست. هر کاری داری بگو؛ من پیش‌نویس می‌سازم و شما تأیید می‌کنی.',
};

export function renderAgent(view) {
  if (!ui.chat.length) {
    for (const log of state.chatLog || []) ui.chat.push({ who:'me',text:log.text },{who:'ai',text:log.reply,note:'گفتگوی ذخیره‌شده',steps:log.steps||[]});
    if (!ui.chat.length) ui.chat.push({ who:'ai', text: state.settings.rulesConfirmed ? HELLO[role()] || '' : can('settings') ? 'خوش آمدید. برای شروع، نام شرکت، کدینگ، سقف تنخواه و قواعد مدارک را در قوانین بررسی و تأیید کنید.' : 'خوش آمدید. حسابدار باید ابتدا قواعد تنخواه را تأیید کند.' });
  }
  view.innerHTML = `<div class="agent">
    <section class="thread-wrap"><div class="thread" id="thread"></div>
      <form class="composer" id="composer">
        <div class="pending" id="pending"></div>
        <div class="chips" id="chips">${(CHIPS[role()] || []).map(c => `<button type="button" class="qchip">${esc(c)}</button>`).join('')}</div>
        <div class="input-row">
          <label class="icon-btn" title="پیوست عکس فاکتور یا فیش" ${can('expense') ? '' : 'hidden'}><input type="file" id="files" accept="image/*,application/pdf" multiple hidden><svg viewBox="0 0 24 24"><path d="M16.5 6.5 8.4 14.6a2 2 0 0 0 2.8 2.8l8.1-8.1a4 4 0 0 0-5.6-5.6L5.5 11.9a6 6 0 0 0 8.5 8.5l6.5-6.5"/></svg></label>
          <textarea id="msg" rows="1" placeholder="مثلاً: دیروز بنزین ۵٬۰۰۰٬۰۰۰ ریال کارت کشیدم" aria-label="پیام به دستیار"></textarea>
          <button type="button" class="icon-btn" id="mic" title="گفتن به‌جای نوشتن" hidden><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
          <button class="send" id="send" aria-label="ارسال"><svg viewBox="0 0 24 24"><path d="M4 12h14M12 5l-7 7 7 7"/></svg></button>
        </div>
        <p class="hint">${aiReady() ? 'DeepSeek تنظیم شده؛ اتصال از بخش قوانین قابل آزمون است' : 'حالت موتور قاعده؛ اتصال هوش مصنوعی تنظیم نشده'} · هر تغییر مالی را پیش از اجرا تأیید می‌کنید.</p>
      </form></section>
    <aside class="side-col"><div id="fundFind"></div><div class="side" id="side"></div></aside></div>`;
  drawThread(); drawFundFind(); refreshAgentSide(); wireComposer();
}

// Search box for finance roles: type a name or code, see each custodian's balance, pick one.
const nq = s => String(s || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/\u200c/g, ' ').toLowerCase();
function drawFundFind() {
  const box = $('#fundFind'); if (!box) return;
  if (!can('allFunds') || !custodians().length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="finder"><input id="ffQ" type="search" placeholder="جستجوی تنخواه‌دار و مانده (نام یا کد)" aria-label="جستجوی تنخواه‌دار" autocomplete="off" value="${esc(ui.fundQ || '')}"><div class="ff-list" id="ffList" role="listbox"></div></div>`;
  const q = $('#ffQ');
  q.oninput = () => { ui.fundQ = q.value; listFunds(); };
  q.onfocus = () => listFunds(true);
  q.onkeydown = e => { if (e.key === 'Escape') { q.value = ui.fundQ = ''; $('#ffList').innerHTML = ''; } if (e.key === 'Enter') $('#ffList [data-fund]')?.click(); };
  listFunds(false);
}
function listFunds(open = Boolean(ui.fundQ)) {
  const list = $('#ffList'); if (!list) return;
  if (!open) { list.innerHTML = ''; return; }
  const words = nq(ui.fundQ).trim().split(/\s+/).filter(Boolean);
  const hits = custodians().filter(m => words.every(w => nq(m.name + ' ' + (m.detailCode || '')).includes(w)));
  list.innerHTML = hits.length ? hits.map(m => { const fd = fundData(m.id), need = fd.expenses.filter(e => ['needs_docs', 'returned'].includes(e.status)).length;
    return `<button class="ff-row ${m.id === activeFundId() ? 'on' : ''}" data-fund="${esc(m.id)}" role="option"><span><b>${esc(m.name)}</b><small>${esc(m.detailCode || '')}${need ? ' · ' + need.toLocaleString('fa-IR') + ' مورد ناقص' : ''}</small></span><span class="num">${esc(fm(fd.balance))}</span></button>`; }).join('')
    : '<p class="muted pad">تنخواه‌داری پیدا نشد.</p>';
  list.querySelectorAll('[data-fund]').forEach(b => b.onmousedown = b.onclick = e => { e.preventDefault(); ui.fund = b.dataset.fund; ui.fundQ = ''; $('#ffQ').value = ''; list.innerHTML = ''; $('#ffQ').blur(); refreshAgentSide(); });
}

// Default cover range: from the oldest open expense (or month start) to today.
function coverCardFor(range) {
  const t = todayJ(), fid = activeFundId();
  const open = fid ? fundData(fid).expenses.filter(e => ['ready', 'needs_docs', 'returned'].includes(e.status)).map(e => e.date).sort() : [];
  let from = range?.from || (open[0] && open[0] < monthStartJ(t) ? open[0] : monthStartJ(t)), to = range?.to || t;
  if (from > to) [from, to] = [to, from];
  if (fid && range && !coverCandidates(fid, from, to).length && open.length) { from = open[0] < monthStartJ(t) ? open[0] : monthStartJ(t); to = t; }
  return { type: 'cover', fid, from, to };
}
// Opened from the covers page: show the cover card in the conversation without asking the model.
export function openCoverCard() {
  ui.view = 'agent';
  ui.chat.push({ who: 'ai', text: 'هزینه‌های باز این تنخواه؛ بازه را در صورت نیاز تغییر بده و ارسال کن.', cards: [coverCardFor(null)] });
  globalThis.dispatchEvent(new Event('lufai:render'));
}

export function refreshAgentSide() {
  if (document.activeElement?.id === 'ffQ') listFunds(true);
  const side = $('#side'); if (!side) return;
  const fid = activeFundId(), s = state.settings;
  let html = '';
  if (!s.rulesConfirmed) html += `<div class="alert warn"><b>قوانین هنوز فعال نشده.</b> ${can('settings') ? 'سقف، حد بدون فاکتور و سرفصل‌ها را تأیید کنید.' : 'حسابدار باید ابتدا قوانین را تأیید کند.'}${can('settings') ? '<button class="btn small" data-go="settings">تنظیم قوانین</button>' : ''}</div>`;
  if (fid) {
    const fd = fundData(fid), pct = Math.max(0, Math.min(100, Math.round(fd.balance / s.ceiling * 100)));
    const needs = fd.expenses.filter(e => ['needs_docs', 'returned'].includes(e.status));
    html += `<div class="fund-card"><div class="fc-top"><span>تنخواه ${esc(memberName(fid))}</span><small>سقف ${esc(fm(s.ceiling))}</small></div>
      <div class="fc-bal">${esc(fmPlain(fd.balance))}<small>${unitLabel()}</small></div>
      <div class="meter" role="meter" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <dl><div><dt>در جریان</dt><dd>${esc(fm(fd.pending))}</dd></div><div><dt>تأییدشده</dt><dd>${esc(fm(fd.approved))}</dd></div>
      <div><dt>تا سقف</dt><dd>${esc(fm(topUpAmount(fd.balance, s)))}</dd></div>${fd.rejectedDebt ? `<div><dt>مطالبات از تنخواه‌دار</dt><dd class="bad-t">${esc(fm(fd.rejectedDebt))}</dd></div>` : ''}${fd.personalBalance ? `<div><dt>بدهی شرکت بابت پرداخت شخصی</dt><dd>${esc(fm(fd.personalBalance))}</dd></div>` : ''}</dl><button class="btn small ghost" data-go="ledger">گردش و مانده‌ها</button></div>`;
    if (needs.length) html += `<div class="side-box"><h4>نیازمند اقدام <span class="count">${needs.length}</span></h4>${needs.slice(0, 5).map(e => `<button class="mini-row" data-exp="${esc(e.id)}"><span>${esc(e.description)}</span><b>${esc(fm(e.amount))}</b></button>`).join('')}</div>`;
  } else if (can('allFunds')) html += '<div class="alert">هنوز تنخواه‌داری تعریف نشده. از «اعضا» اضافه کنید.</div>';
  if (can('review')) {
    const q = state.covers.filter(c => c.status === 'submitted');
    html += `<div class="side-box"><h4>کارتابل روکش <span class="count">${q.length}</span></h4>${q.slice(0, 5).map(c => `<button class="mini-row" data-cover="${esc(c.id)}"><span>${esc(memberName(c.custodian))} · ${esc(ltrCodes(c.no))}</span><b>${esc(fm(c.total))}</b></button>`).join('') || '<p class="muted">روکشی در انتظار نیست.</p>'}</div>`;
  }
  html += `<div class="side-box rules"><h4>قوانین فعال</h4><ul><li>سقف تنخواه: <b>${esc(fm(s.ceiling))}</b></li><li>بدون فاکتور تا: <b>${esc(fm(s.noInvoiceLimit))}</b></li><li>معاف از مدرک: ${esc(state.categories.filter(c => c.exempt && c.active !== false).map(c => c.name).join('، ') || '—')}</li>${s.slipRequired ? '<li>پرداخت غیرنقدی بالای حد: فیش لازم</li>' : ''}</ul></div>`;
  side.innerHTML = html;
  side.querySelectorAll('[data-cover]').forEach(b => b.onclick = () => { ui.coverId = b.dataset.cover; go('covers'); });
  side.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  side.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => globalThis.dispatchEvent(new CustomEvent('lufai:expense', { detail: b.dataset.exp })));
}

function drawThread() {
  const t = $('#thread'); if (!t) return;
  t.innerHTML = ui.chat.map((m, i) => `<div class="msg ${m.who}">
    ${m.who === 'ai' ? '<img class="av" src="brand/lufai-official.webp" alt="">' : ''}
    <div class="bubble">${m.files?.length ? `<div class="thumbs">${m.files.map(f => fileThumb(f, f.preview || '')).join('')}</div>` : ''}
      ${m.text ? `<p>${esc(m.text)}</p>` : ''}${m.thinking ? '<p class="typing"><i></i><i></i><i></i> در حال بررسی…</p>' : ''}
      ${m.note ? `<p class="note">${esc(m.note)}</p>` : ''}${m.steps?.length ? `<details><summary>مراحل بررسی</summary><ul>${m.steps.map(step=>`<li>${esc(({get_rules:'قوانین تنخواه',get_fund:'مانده و گردش تنخواه',search_expenses:'جستجوی هزینه‌ها',get_expense:'بررسی هزینه',find_custodian:'یافتن تنخواه‌دار',list_funds:'فهرست تنخواه‌ها',pending_covers:'روکش‌های در انتظار'})[step]||'بررسی اطلاعات مجاز')}</li>`).join('')}</ul></details>` : ''}
      ${(m.cards || []).map((c, j) => `<div class="card" data-card="${i}:${j}">${cardHtml(c)}</div>`).join('')}
    </div></div>`).join('');
  wireCards(t); hydrateThumbs(t); wireThumbs(t);
  t.scrollTop = t.scrollHeight;
}

// ---------- cards ----------
function cardHtml(c) {
  if (c.dropped) return '<p class="muted">پیش‌نویس کنار گذاشته شد.</p>';
  if (c.type === 'action') return actionCard(c);
  if (c.type === 'expense') return expenseCard(c);
  if (c.type === 'balance') return balanceCard();
  if (c.type === 'cover') return coverCard(c);
  if (c.type === 'charge') return chargeCard(c);
  if (c.type === 'issues') return issuesCard();
  if (c.type === 'nav') return `<button class="btn" data-go="${esc(c.view)}">${esc(c.label)}</button>`;
  return '';
}

function expenseCard(c) {
  const d = c.draft, fid = c.fid || activeFundId();
  if (c.saved) return `<div class="saved"><b>ثبت شد</b> · ${esc(d.description)} · ${esc(fm(d.amount))} ${chipFor(c.status)}</div>`;
  const r = check(fid, { ...d, invoices: d.att.filter(a => a.kind === 'invoice'), slips: d.att.filter(a => a.kind === 'slip') });
  const cats = state.categories.filter(x => x.active !== false);
  const conf = d.ai ? `<span class="conf ${d.ai.confidence >= 0.8 ? 'hi' : d.ai.confidence >= 0.6 ? 'mid' : 'lo'}">اطمینان ${Math.round(d.ai.confidence * 100).toLocaleString('fa-IR')}٪</span>` : '';
  return `<div class="draft"><div class="draft-h"><b>پیش‌نویس هزینه</b>${conf}${c.fid && can('allFunds') ? `<small>تنخواه ${esc(memberName(fid))}</small>` : ''}</div>
    <div class="grid2">
      <label>مبلغ (${unitLabel()})<input inputmode="numeric" data-f="amount" value="${d.amount ? esc(fmPlain(d.amount)) : ''}" placeholder="مثلاً ۸٬۵۰۰٬۰۰۰"></label>
      <label>تاریخ<input data-f="date" value="${esc(d.date || '')}" placeholder="${esc(todayJ())}" dir="ltr"></label>
      <label class="span2">شرح<input data-f="description" value="${esc(d.description || '')}" maxlength="200"></label>
      <label>سرفصل<select data-f="categoryId"><option value="">انتخاب…</option>${cats.map(x => `<option value="${esc(x.id)}" ${x.id === d.categoryId ? 'selected' : ''}>${esc(x.name)}${x.exempt ? ' · معاف' : ''}</option>`).join('')}</select></label>
      <label>روش پرداخت<select data-f="method"><option value="">انتخاب…</option>${Object.entries(METHODS).map(([k, v]) => `<option value="${k}" ${k === d.method ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="span2">منبع پول<select data-f="paymentSource"><option value="petty_cash" ${d.paymentSource !== 'personal' ? 'selected' : ''}>وجه تنخواه شرکت</option><option value="personal" ${d.paymentSource === 'personal' ? 'selected' : ''}>حساب یا وجه شخصی تنخواه‌دار</option></select></label>
    </div>
    ${d.att.length ? `<div class="atts">${d.att.map((a, k) => `<div class="att">${fileThumb(a, a.preview || '')}<select data-att="${k}" aria-label="نوع مدرک"><option value="invoice" ${a.kind === 'invoice' ? 'selected' : ''}>فاکتور</option><option value="slip" ${a.kind === 'slip' ? 'selected' : ''}>فیش پرداخت</option><option value="other" ${a.kind === 'other' ? 'selected' : ''}>سایر</option></select></div>`).join('')}</div>` : ''}
    <div class="checks">
      ${r.need.invoice || r.need.slip ? `<p class="req">مدرک لازم: ${[r.need.invoice && 'فاکتور', r.need.slip && 'فیش پرداخت'].filter(Boolean).join(' + ')} <small>(${esc(r.need.reason)})</small></p>` : `<p class="req ok-t">${esc(r.need.reason || 'مدرک لازم نیست')}</p>`}
      ${r.blocks.map(b => `<p class="bad-t">✕ ${esc(b)}</p>`).join('')}
      ${r.missing.length ? `<p class="warn-t">کمبود: ${esc(r.missing.join('، '))} — ثبت می‌شود ولی تا ضمیمهٔ مدرک وارد روکش نمی‌شود.</p>` : ''}
      ${r.warns.map(w => `<p class="warn-t">! ${esc(w)}</p>`).join('')}
    </div>
    <div class="row end">${can('expense') ? `<label class="btn ghost small add-doc">افزودن مدرک<input type="file" accept="image/*,application/pdf" multiple hidden data-add></label>` : ''}
      <button class="btn ghost small" data-act="drop">حذف</button>
      <button class="btn primary" data-act="save" ${r.blocks.length || !state.settings.rulesConfirmed ? 'disabled' : ''}>${r.status === 'ready' ? 'تأیید و ثبت' : 'ثبت (منتظر مدرک)'}</button></div></div>`;
}
const chipFor = s => `<span class="chip ${s === 'ready' ? 'ok' : 'warn'}">${s === 'ready' ? 'آماده روکش' : 'نیازمند مدرک'}</span>`;

function balanceCard() {
  const list = can('allFunds') ? custodians() : [me()];
  if (!list.length) return '<p>تنخواه‌داری وجود ندارد.</p>';
  return `<table class="mini"><thead><tr><th>تنخواه</th><th>مانده</th><th>در جریان</th><th>تا سقف</th></tr></thead><tbody>${list.map(m => {
    const fd = fundData(m.id); return `<tr><td>${esc(m.name)}</td><td class="num">${esc(fm(fd.balance))}</td><td class="num">${esc(fm(fd.pending))}</td><td class="num">${esc(fm(topUpAmount(fd.balance, state.settings)))}</td></tr>`;
  }).join('')}</tbody></table>`;
}

function coverCard(c) {
  const fid = c.fid || activeFundId();
  if (c.done) return `<div class="saved"><b>روکش ${esc(ltrCodes(c.done.no))} ارسال شد</b> · ${esc(fm(c.done.total))} · ${c.done.items.length.toLocaleString('fa-IR')} قلم${c.done.skipped ? ` · ${c.done.skipped.toLocaleString('fa-IR')} قلم بدون مدرک کنار ماند` : ''}</div>`;
  const items = coverCandidates(fid, c.from, c.to), ready = items.filter(i => i.check.status === 'ready');
  return `<div class="draft"><div class="draft-h"><b>روکش بازه‌ای</b><small>${esc(memberName(fid))}</small></div>
    <div class="grid2"><label>از<input data-r="from" value="${esc(c.from)}" dir="ltr"></label><label>تا<input data-r="to" value="${esc(c.to)}" dir="ltr"></label></div>
    <table class="mini"><tbody>${items.map(i => `<tr class="${i.check.status === 'ready' ? '' : 'dim'}"><td>${esc(i.date)}</td><td>${esc(i.description)}</td><td>${esc(catName(i.categoryId))}</td><td class="num">${esc(fm(i.amount))}</td><td>${i.check.status === 'ready' ? '✓' : '<small class="warn-t">' + esc(i.check.missing.join('، ') || 'ناقص') + '</small>'}</td></tr>`).join('') || '<tr><td>در این بازه هزینه‌ای نیست.</td></tr>'}</tbody></table>
    <div class="row between"><b>جمع روکش: ${esc(fm(ready.reduce((s, e) => s + e.amount, 0)))} · ${ready.length.toLocaleString('fa-IR')} قلم</b>
    <button class="btn primary" data-act="cover" ${ready.length ? '' : 'disabled'}>ارسال برای حسابدار</button></div></div>`;
}

function chargeCard(c) {
  if (c.done) return `<div class="saved"><b>شارژ ثبت شد</b> · ${esc(memberName(c.fid))} · ${esc(fm(c.amount))} · ماندهٔ جدید ${esc(fm(fundData(c.fid).balance))} <button class="btn small ghost" data-go="charges">دیدن در شارژها</button></div>`;
  const list = custodians(); const fid = c.fid || list[0]?.id;
  const fd = fid ? fundData(fid) : null, sug = fd ? topUpAmount(fd.balance, state.settings) : 0;
  return `<div class="draft"><div class="draft-h"><b>ثبت شارژ تنخواه</b></div><div class="grid2">
    <label>تنخواه‌دار<select data-c="fid">${list.map(m => `<option value="${esc(m.id)}" ${m.id === fid ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
    <label>مبلغ (${unitLabel()})<input data-c="amount" inputmode="numeric" value="${c.amount ? esc(fmPlain(c.amount)) : ''}" placeholder="مبلغ را تأیید کنید"></label>
    ${c.amount && c.amount < 1_000_000 ? `<div class="span2 alert warn">مبلغ ${esc(fm(c.amount))} برای شارژ خیلی کم است. منظورتان کدام بود؟
      <span class="row"><button type="button" class="btn small" data-fix="${c.amount * 1000}">${esc(fm(c.amount * 1000))}</button><button type="button" class="btn small" data-fix="${c.amount * 1000000}">${esc(fm(c.amount * 1000000))}</button></span></div>` : ''}
    <label class="span2">شماره پیگیری<input data-c="reference" value="${esc(c.reference || '')}" dir="ltr"></label></div>
    <p class="muted">پیشنهاد سیستم تا سقف: ${esc(fm(sug))} (مانده ${esc(fm(fd?.balance || 0))}) <button class="btn small ghost" data-fix="${sug}">انتخاب مبلغ پیشنهادی</button></p>
    <div class="row end"><button class="btn primary" data-act="charge">ثبت شارژ</button></div></div>`;
}

function issuesCard() {
  const fids = can('allFunds') ? custodians().map(m => m.id) : [me().id];
  const list = state.expenses.filter(e => fids.includes(e.custodian) && ['needs_docs', 'returned'].includes(e.status));
  if (!list.length) return '<p class="ok-t">مورد ناقصی نیست. 👌</p>'.replace(' 👌', '');
  return `<table class="mini"><tbody>${list.map(e => `<tr><td>${esc(e.date)}</td><td>${esc(e.description)}</td><td class="num">${esc(fm(e.amount))}</td><td>${e.status === 'returned' ? 'برگشتی' : 'کمبود مدرک'}</td><td><button class="btn small" data-exp="${esc(e.id)}">رفع</button></td></tr>`).join('')}</tbody></table>`;
}

// ---------- events ----------
function wireThumbs(root) {
  root.querySelectorAll('.thumb[data-fid]').forEach(b => { if (b.dataset.fid) b.onclick = () => openFile(b.dataset.fid, b.title, b.querySelector('img') ? 'image/jpeg' : 'application/pdf'); });
}
function wireCards(root) {
  root.querySelectorAll('[data-card]').forEach(el => {
    const [i, j] = el.dataset.card.split(':').map(Number), c = ui.chat[i].cards[j];
    const redraw = () => { el.innerHTML = cardHtml(c); wireOne(el, c, redraw); hydrateThumbs(el); wireThumbs(el); };
    wireOne(el, c, redraw);
  });
}
function wireOne(el, c, redraw) {
  if (c.dropped) return;
  c.requestId ||= 'request-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2));
  el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  el.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => globalThis.dispatchEvent(new CustomEvent('lufai:expense', { detail: b.dataset.exp })));
  if (c.type === 'expense' && !c.saved) {
    // A field's change event fires on the same press that hits a card button; redrawing then would
    // replace the button under the pointer and swallow the click. Update the draft, redraw after the press.
    el.onpointerdown = e => { c.pressing = Boolean(e.target.closest('[data-act]')); };
    el.onpointerup = () => setTimeout(() => { c.pressing = false; if (c.stale && !c.saving && !c.saved && !c.dropped) { c.stale = false; redraw(); } });
    el.querySelectorAll('[data-f]').forEach(inp => inp.onchange = () => {
      const f = inp.dataset.f, v = inp.value;
      c.draft[f] = f === 'amount' ? toRial(v) : f === 'date' ? (parseJ(v) || v) : v;
      if (f === 'categoryId' && c.draft.ai) c.draft.ai = { ...c.draft.ai, confidence: 1, overridden: true };
      if (c.pressing) { c.stale = true; return; }
      redraw();
    });
    el.querySelectorAll('[data-att]').forEach(s => s.onchange = () => { c.draft.att[+s.dataset.att].kind = s.value; redraw(); });
    const add = el.querySelector('[data-add]');
    if (add) add.onchange = async () => { const files = [...add.files]; for (const f of files) { try { const u = await upload(f); c.draft.att.push({ ...u, kind: c.draft.att.some(a => a.kind === 'invoice') ? 'slip' : 'invoice' }); } catch (e) { toast(e.message, 'bad'); } } redraw(); };
    el.querySelector('[data-act="drop"]').onclick = () => { c.saved = false; c.dropped = true; el.remove(); };
    el.querySelector('[data-act="save"]').onclick = async event => {
      if (c.saving) return;
      const d = c.draft, fresh = check(c.fid || activeFundId(), { ...d, invoices: d.att.filter(a => a.kind === 'invoice'), slips: d.att.filter(a => a.kind === 'slip') });
      if (fresh.blocks.length || !state.settings.rulesConfirmed) { c.stale = false; redraw(); return toast(fresh.blocks[0] || 'قوانین تنخواه هنوز فعال نشده است.', 'bad'); }
      c.saving = true; c.stale = false; event.currentTarget.disabled = true;
      try {
        const res = await saveExpense({ ...d, invoices: d.att.filter(a => a.kind === 'invoice').map(strip), slips: d.att.filter(a => a.kind === 'slip').map(strip) }, c.fid || activeFundId(), c.requestId);
        c.saved = true; c.status = res.status; redraw(); refreshAgentSide();
        toast(res.status === 'ready' ? 'هزینه ثبت شد و آمادهٔ روکش است.' : 'هزینه ثبت شد؛ مدرک را تکمیل کنید.', 'ok');
      } catch (e) { toast(e.message, 'bad'); } finally { c.saving = false; redraw(); }
    };
  }
  if (c.type === 'cover' && !c.done) {
    el.querySelectorAll('[data-r]').forEach(inp => inp.onchange = () => { const v = parseJ(inp.value); if (v) { c[inp.dataset.r] = v; redraw(); } else toast('تاریخ را به شکل ۱۴۰۵/۰۹/۱۰ وارد کنید.', 'bad'); });
    const b = el.querySelector('[data-act="cover"]');
    if (b) b.onclick = async () => { try { b.disabled = true; c.done = await submitCover(c.fid || activeFundId(), c.from, c.to, c.requestId); redraw(); refreshAgentSide(); toast('روکش برای حسابدار ارسال شد.', 'ok'); } catch (e) { b.disabled = false; toast(e.message, 'bad'); } };
  }
  if (c.type === 'charge' && !c.done) {
    el.querySelector('[data-c="fid"]')?.addEventListener('change', e => { c.fid = e.target.value; c.amount = 0; redraw(); });
    el.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => { c.amount = Number(b.dataset.fix); redraw(); });
    el.querySelector('[data-act="charge"]').onclick = async event => {
      if (c.saving) return;
      const fid = el.querySelector('[data-c="fid"]').value, amount = toRial(el.querySelector('[data-c="amount"]').value);
      if (amount < 1_000_000 && !c.smallOk) { c.amount = amount; c.smallOk = true; redraw(); return toast('مبلغ کم است؛ اگر درست است دوباره «ثبت شارژ» را بزنید.', 'bad'); }
      c.saving = true; event.currentTarget.disabled = true;
      try { await recordCharge(fid, amount, { reference: el.querySelector('[data-c="reference"]').value, requestId:c.requestId }); ui.fund = fid; Object.assign(c, { done: true, fid, amount }); redraw(); refreshAgentSide(); toast('شارژ ثبت شد.', 'ok'); }
      catch (e) { toast(e.message, 'bad'); } finally { c.saving = false; redraw(); }
    };
  }
  if (c.type === 'action' && !c.done) {
    el.querySelector('[data-act="cancel-action"]')?.addEventListener('click', () => { c.dropped = true; redraw(); });
    el.querySelector('[data-act="confirm-action"]')?.addEventListener('click', async event => {
      if (c.saving) return; c.saving = true; event.currentTarget.disabled = true;
      try {
        const action = c.proposal, current = state.expenses.find(e => e.id === action.expenseId);
        if (!current || current.updated !== action.expectedUpdated) throw new Error('اطلاعات هزینه تغییر کرده؛ دوباره از دستیار درخواست کنید.');
        if (action.action === 'delete_expense') await deleteExpense(current.id, action.expectedUpdated, action.reason, c.requestId);
        else await saveExpense({ ...current, ...action.changes, expectedUpdated: action.expectedUpdated }, current.custodian, c.requestId);
        c.done = true; toast('تغییر تأییدشده انجام شد.', 'ok'); refreshAgentSide();
      } catch (e) { toast(e.message, 'bad'); } finally { c.saving = false; redraw(); }
    });
  }
}
function actionCard(c) {
  if (c.done) return '<div class="saved">تغییر تأییدشده انجام شد.</div>';
  const p = c.proposal, e = state.expenses.find(x => x.id === p.expenseId);
  if (!e || e.updated !== p.expectedUpdated) return '<p class="warn-t">این پیشنهاد قدیمی شده است؛ دوباره درخواست کنید.</p>';
  const labels = { amount:'مبلغ ریال',date:'تاریخ',description:'شرح',categoryId:'سرفصل',method:'روش پرداخت',paymentSource:'منبع پول',vendor:'فروشنده',invoiceNo:'شماره فاکتور' };
  const val = (k,v) => k === 'amount' ? fm(v) : k === 'categoryId' ? catName(v) : k === 'method' ? METHODS[v] : k === 'paymentSource' ? v === 'personal' ? 'شخصی' : 'تنخواه' : v;
  const deletion = p.action === 'delete_expense';
  return `<div class="draft"><h3>${deletion ? 'پیشنهاد حذف هزینه' : 'پیشنهاد ویرایش هزینه'}</h3><p>${esc(memberName(e.custodian))} · ${esc(e.date)} · ${esc(e.description)} · ${esc(fm(e.amount))}</p>${deletion ? '<p>ردیف از هزینه‌ها حذف و با سابقه و دلیل در سطل بازیابی نگهداری می‌شود.</p>' : `<table class="mini"><thead><tr><th>فیلد</th><th>قبلی</th><th>پیشنهاد</th></tr></thead><tbody>${Object.entries(p.changes).map(([k,v])=>`<tr><td>${esc(labels[k]||k)}</td><td>${esc(val(k,e[k]))}</td><td>${esc(val(k,v))}</td></tr>`).join('')}</tbody></table>`}<p>${esc(p.reason)}</p><div class="row end"><button class="btn ghost" data-act="cancel-action">انصراف</button><button class="btn primary" data-act="confirm-action">${deletion ? 'تأیید حذف این هزینه' : 'تأیید این تغییرات'}</button></div></div>`;
}
const strip = a => ({ id: a.id, name: a.name, type: a.type, kind: a.kind });

function drawPending() {
  const p = $('#pending'); if (!p) return;
  p.innerHTML = pendingFiles.map((f, i) => `<span class="pf">${/^image\//.test(f.type) ? `<img src="${esc(f.preview)}" alt="">` : '<b>PDF</b>'}<button type="button" data-rm="${i}" aria-label="حذف">×</button></span>`).join('');
  p.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { pendingFiles.splice(+b.dataset.rm, 1); drawPending(); });
}

function wireComposer() {
  const form = $('#composer'), msg = $('#msg'), files = $('#files');
  msg.value = ui.composer || '';
  msg.oninput = () => { ui.composer = msg.value; msg.style.height = 'auto'; msg.style.height = Math.min(140, msg.scrollHeight) + 'px'; };
  msg.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } };
  files.onchange = () => { if (pendingFiles.length + files.files.length > 5) { toast('در هر پیام حداکثر پنج فایل انتخاب کنید.', 'bad'); files.value = ''; return; } for (const f of files.files) pendingFiles.push(Object.assign(f, { preview: URL.createObjectURL(f) })); files.value = ''; drawPending(); };
  $$('.qchip').forEach(b => b.onclick = () => { msg.value = b.textContent; form.requestSubmit(); });
  form.onsubmit = e => { e.preventDefault(); send(msg.value.trim()); };
  drawPending(); setupMic(msg);
}

// Voice input with the browser's speech recognition (Persian), when the browser offers it.
function setupMic(msg) {
  const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition, mic = $('#mic');
  if (!SR || !mic) { if (mic) mic.title = 'مرورگر شما گفتار فارسی را پشتیبانی نمی‌کند؛ می‌توانید تایپ کنید یا از دیکته صفحه‌کلید استفاده کنید.'; return; }
  mic.hidden = false;
  mic.onclick = () => {
    if (dictation) { dictation.stop(); return; }
    const base = msg.value; dictation = new SR(); dictation.lang = 'fa-IR'; dictation.interimResults = true;
    dictation.onresult = ev => { msg.value = (base + ' ' + [...ev.results].map(r => r[0].transcript).join(' ')).trim(); ui.composer = msg.value; };
    dictation.onend = () => { dictation = null; mic.classList.remove('on'); };
    dictation.onerror = ev => { toast(ev.error === 'not-allowed' ? 'اجازه میکروفون داده نشده؛ متن را تایپ کنید یا مجوز مرورگر را بررسی کنید.' : 'تبدیل گفتار انجام نشد؛ متن را تایپ کنید یا دوباره امتحان کنید.', 'bad'); };
    try { dictation.start(); mic.classList.add('on'); } catch { dictation = null; }
  };
}

async function send(text) {
  if (busy || (!text && !pendingFiles.length)) return;
  if (!can('chat')) return toast('دسترسی شما فعال نیست.', 'bad');
  const token = state.token;
  busy = true; $('#send').disabled = true;
  if (can('allFunds')) { const who = findCustodianIn(text); if (who) ui.fund = who.id; }
  const fid = activeFundId() || '';
  const blobs = pendingFiles.slice(); pendingFiles = []; drawPending();
  $('#msg').value = ''; ui.composer = '';
  const userMsg = { who:'me',text,files:blobs.map(f=>({name:f.name,type:f.type,preview:f.preview})) };
  const aiMsg = { who:'ai',text:'',thinking:true,cards:[] };
  ui.chat.push(userMsg,aiMsg); drawThread();
  try {
    const uploaded = await Promise.allSettled(blobs.map(upload));
    if (state.token !== token) return;
    const up = uploaded.map(r=>r.status === 'fulfilled' ? r.value : null);
    const fileOrder = up.map((u,i)=>u ? i : -1).filter(i=>i >= 0);
    const history = ui.chat.slice(-10,-2).map(m=>(m.who==='me'?'کاربر: ':'دستیار: ')+(m.text||'')).join('\n').slice(-2000);
    const drafts = pendingDraftCards().filter(c=>(c.fid||fid)===fid).slice(-3).map(c=>({draftId:c.draftId,amount_rial:c.draft.amount||null,date:c.draft.date,description:c.draft.description,method:c.draft.method,categoryId:c.draft.categoryId,paymentSource:c.draft.paymentSource}));
    const pc = ui.chat.flatMap(m=>m.cards||[]).filter(c=>c.type==='charge'&&!c.done&&!c.dropped&&(c.fid||fid)===fid).at(-1);
    const pendingCharge = pc ? {draftId:pc.draftId,custodian:pc.fid||fid,text:pc.sourceText||''} : null;
    const plan = await think({text,fileIds:fileOrder.map(i=>up[i].id),ctx:agentCtx(),history,fund:fid,drafts,pendingCharge});
    if (state.token !== token) return;
    (plan.images||[]).forEach(x=>{x.index=fileOrder[x.index]??-1;});
    (plan.expenses||[]).forEach(x=>{x.images=(x.images||[]).map(i=>fileOrder[i]).filter(i=>i!==undefined);});
    const att = blobs.map((f,i)=>({...up[i],name:f.name,type:up[i]?.type||f.type,preview:f.preview,kind:plan.images?.find(x=>x.index===i)?.kind||'other',uploaded:Boolean(up[i])}));
    if (up.some(u=>!u)) aiMsg.note = 'بعضی ضمائم بارگذاری نشدند؛ قبل از ثبت دوباره اضافه کنید.';
    act(plan,aiMsg,att,text); aiMsg.steps=plan.steps||[];
    aiMsg.thinking=false; drawThread(); refreshAgentSide();
    await mutate('saveConversation',{fund:fid,text,reply:aiMsg.text,provider:plan.provider||'rules',steps:aiMsg.steps,files:up.filter(Boolean).map(f=>({id:f.id}))})
      .catch(()=>{aiMsg.note=[aiMsg.note,'ذخیره سابقه گفتگو انجام نشد؛ اطلاعات مالی ثبت‌شده محفوظ است.'].filter(Boolean).join(' ');});
  } catch(e) { if(state.token===token){aiMsg.text=e.message||'بررسی پیام انجام نشد؛ دوباره امتحان کنید.';aiMsg.thinking=false;} }
  finally { if(state.token===token){busy=false;if($('#send'))$('#send').disabled=false;drawThread();refreshAgentSide();} }
}
function pendingDraftCards() { return ui.chat.flatMap(m=>m.cards||[]).filter(c=>c.type==='expense'&&!c.saved&&!c.dropped); }
const draftId = ()=>'draft-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2));

// Turn the plan into cards, inside the role's permissions.
function act(plan, msg, att, text) {
  const intent = plan.intent, deniedText = 'این کار در دسترسی نقش ' + ROLE_NAME[role()] + ' نیست.';
  msg.text = plan.reply || '';
  const questions = Array.isArray(plan.questions) ? [...new Set(plan.questions.filter(q => typeof q === 'string' && q.trim()))] : [];
  msg.note = [msg.note,plan.note,...questions].filter(Boolean).join(' ');
  if (plan.actions?.length) { if(!can('expense')){msg.text=deniedText;return;} msg.cards=plan.actions.map(proposal=>({type:'action',proposal}));return; }
  const need = { expense: 'expense', cover: 'cover', charge: 'charge', review: 'review', settings: 'settings', members: 'members' }[intent];
  if (need && !can(need)) { msg.text = deniedText; return; }
  if (intent === 'expense' || (att.length && can('expense'))) {
    const exps = plan.expenses?.length ? plan.expenses : [{ amount: null, date: todayJ(), description: '', method: '', categoryId: '', confidence: 0, images: [] }];
    const used = new Set();
    msg.cards = [];
    for (const e of exps) {
      let mine=att.filter((a,i)=>e.images?.includes(i)); if(exps.length===1)mine=att;
      const existing = e.draftId ? pendingDraftCards().find(c=>c.draftId===e.draftId) : null;
      const d = { amount:e.amount||0,date:e.date||todayJ(),description:e.description||'',method:e.method||'',categoryId:e.categoryId||'',paymentSource:e.paymentSource||'petty_cash',vendor:e.vendor,invoiceNo:e.invoiceNo,
        att:mine.filter(a=>a.uploaded),ai:{confidence:e.confidence,source:e.amountSource,amountMismatch:e.amountMismatch,by:plan.provider||'rules'} };
      if(existing){d.vendor=e.vendor||existing.draft.vendor;d.invoiceNo=e.invoiceNo||existing.draft.invoiceNo;d.ai=e.confidence?d.ai:existing.draft.ai;d.att=[...existing.draft.att,...d.att.filter(a=>!existing.draft.att.some(x=>x.id===a.id))];existing.draft=d;msg.note=[msg.note,'پیش‌نویس قبلی تکمیل شد؛ برای ثبت، همان کارت را تأیید کنید.'].filter(Boolean).join(' ');}
      else msg.cards.push({type:'expense',draftId:draftId(),fid:can('allFunds')?activeFundId():null,draft:d});
    }
    if (!msg.text) msg.text = exps.length > 1 ? `${exps.length.toLocaleString('fa-IR')} هزینه پیدا کردم؛ هر کدام را بررسی و تأیید کن.` : 'پیش‌نویس آماده است؛ بررسی کن و تأیید بزن.';
    return;
  }
  if (intent === 'balance') { msg.cards = [{ type: 'balance' }]; msg.text ||= 'وضعیت تنخواه:'; return; }
  if (intent === 'cover') { msg.cards = [coverCardFor(plan.range)]; msg.text ||= 'هزینه‌های آماده در این بازه:'; return; }
  if (intent === 'charge') {
    const who = findCustodianIn(text) || (plan.charge?.custodian ? findCustodianIn(plan.charge.custodian) : null);
    const pending = plan.charge?.draftId ? ui.chat.flatMap(m=>m.cards||[]).find(c=>c.type==='charge'&&!c.done&&c.draftId===plan.charge.draftId) : null;
    if(pending){pending.amount=plan.charge.amount||0;if(who)pending.fid=who.id;msg.cards=[];msg.note=[msg.note,'کارت شارژ قبلی تکمیل شد؛ مبلغ و تنخواه‌دار را بررسی و تأیید کنید.'].filter(Boolean).join(' ');}
    else msg.cards = [{ type: 'charge', draftId:draftId(),sourceText:text,fid: who?.id || activeFundId(), amount: plan.charge?.amount || 0, named: Boolean(who) }];
    msg.text = who ? `شارژ تنخواه ${who.name}؛ مبلغ را بررسی و ثبت کن.` : 'تنخواه‌دار را انتخاب و مبلغ را بررسی کن.'; return;
  }
  if (intent === 'issues') { msg.cards = [{ type: 'issues' }]; msg.text ||= 'موارد نیازمند اقدام:'; return; }
  const nav = { review: ['covers', 'باز کردن کارتابل روکش‌ها'], archive: ['archive', 'باز کردن بایگانی'], settings: ['settings', 'باز کردن قوانین و سرفصل‌ها'], members: ['members', 'باز کردن اعضا و دسترسی‌ها'] }[intent];
  if (nav) { msg.cards = [{ type: 'nav', view: nav[0], label: nav[1] }]; msg.text ||= 'از اینجا ادامه بده:'; return; }
  msg.text ||= 'می‌تونی هزینه‌ات رو بنویسی یا عکس فاکتور و فیش رو بفرستی؛ مانده، روکش و پیگیری مدارک هم از همین‌جاست.';
}
