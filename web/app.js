import { showAuth, showDashboard } from './auth.js';

const $ = selector => document.querySelector(selector);
const view = $('#view');
const dialog = $('#dialog');
const dialogBody = $('#dialog-body');
const numerals = new Intl.NumberFormat('fa-IR');
const fm = amount => numerals.format(amount);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const days = value => String(value).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const dateFormat = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: 'Asia/Tehran', year: 'numeric', month: 'long', day: 'numeric' });
const chron = value => dateFormat.format(new Date(value));
const roles = { owner: 'مالک و حسابدار', accountant: 'حسابدار', custodian: 'تنخواه‌دار' };
const pay = { transfer: 'انتقال بانکی', paper: 'فیش کاغذی', card: 'کارتخوان', cash: 'نقدی' };
const statusLabels = { ready: 'آماده تحویل', correct: 'نیاز به اصلاح', void: 'لغو شده', submitted: 'در انتظار بررسی', approved: 'تأیید شده', returned: 'برگشت خورده' };
const pages = { dashboard: ['نمای کلی', 'home'], expenses: ['هزینه‌ها', 'expense'], charges: ['شارژها', 'wallet'], covers: ['روکش و اسناد', 'folder'], settings: ['تنظیمات', 'settings'] };
const paths = {
  home: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  expense: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6m-6 4h6"/>',
  wallet: '<path d="M19 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M3 8h16"/><path d="M21 10h-6a2 2 0 0 0 0 4h6zM16 12h.1"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18"/>',
  settings: '<path d="M5 5v14m7-14v14m7-14v14"/><circle cx="5" cy="9" r="2" fill="currentColor"/><circle cx="12" cy="15" r="2" fill="currentColor"/><circle cx="19" cy="9" r="2" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  attachment: '<path d="m8 12 6-6a3 3 0 0 1 4 4l-8 8a4 4 0 1 1-6-6l8-8m-1 10 5-5"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 15v5h16v-5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.2M3 12h.2M3 18h.2"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  print: '<path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11h1"/>',
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>';
const badge = status => '<span class="pill ' + escape(status) + '">' + escape(statusLabels[status]) + '</span>';
const btn = (label, action, type = 'primary', glyph = '', extra = '') => '<button type="button" class="btn ' + type +
  '" data-action="' + action + '" ' + extra + '>' + (glyph ? icon(glyph) : '') + label + '</button>';
const link = (label, href, type = 'secondary', glyph = '') => '<a class="btn ' + type + '" href="' + escape(href) + '">' +
  (glyph ? icon(glyph) : '') + label + '</a>';
const input = (name, value = '', extra = '') => '<input name="' + name + '" value="' + escape(value) + '" ' + extra + '>';
const field = (label, control, hint = '', wide = false) => '<label class="field' + (wide ? ' wide' : '') + '">' + label + control +
  (hint ? '<small>' + hint + '</small>' : '') + '</label>';
const area = (name, value = '', required = true) => '<textarea name="' + name + '" maxlength="220" ' + (required ? 'required ' : '') +
  '>' + escape(value) + '</textarea>';
const num = (name, value = '', required = true) => input(name, value, 'dir="ltr" inputmode="numeric" ' + (required ? 'required' : ''));
const dateInput = value => input('date', value, 'dir="ltr" placeholder="۱۴۰۵/۰۹/۰۸" required');
const select = (name, options, active, blank = '') => '<select name="' + name + '" required>' +
  (blank ? '<option value="">' + escape(blank) + '</option>' : '') +
  options.map(([val, label]) => '<option value="' + escape(val) + '"' + (val === active ? ' selected' : '') + '>' + escape(label) + '</option>').join('') + '</select>';
const table = (heads, body) => '<div class="table-scroll"><table><thead><tr>' + heads.map(h => '<th scope="col">' + h +
  '</th>').join('') + '</tr></thead><tbody>' + body + '</tbody></table></div>';
const section = (title, body, action = '', description = '') => '<section class="panel"><div class="panel-head"><div><h2>' + title +
  '</h2>' + (description ? '<p>' + description + '</p>' : '') + '</div>' + action + '</div>' + body + '</section>';
const empty = (glyph, title, hint, action = '') => '<div class="empty"><span class="tile-icon">' + icon(glyph) + '</span><h3>' +
  title + '</h3><p>' + hint + '</p>' + action + '</div>';

let state;
let selectedFund = '';
let simulated = false;
let activePage = 'dashboard';
let loadCounter = 0;
let moreFlags = {};
let toastTimeout;
const canFinance = () => state?.user.role !== 'custodian' && !simulated;
const isOwner = () => state?.user.role === 'owner' && !simulated;

async function api(route, body) {
  const headers = body instanceof FormData ? {} : { 'Content-Type': 'application/json' };
  const response = await fetch('/api/' + route, body === undefined ? {} : {
    method: 'POST', headers, body: body instanceof FormData ? body : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (response.redirected && !data) {
    throw Object.assign(new Error('برای ادامه وارد حساب ChatGPT شوید.'), { status: 401 });
  }
  if (!response.ok || !data) {
    throw Object.assign(new Error(data?.error || 'ارتباط با تنخواه برقرار نشد. دوباره تلاش کنید.'), { status: response.status });
  }
  return data;
}

function notify(text) {
  $('#toast').textContent = text;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { $('#toast').textContent = ''; }, 3800);
}

async function load(afterAuth = false) {
  const turn = ++loadCounter;
  try {
    const next = await api('state' + (selectedFund ? '?fund=' + encodeURIComponent(selectedFund) : ''));
    if (turn !== loadCounter) return;
    state = next;
    showDashboard();
    for (const name of ['expenses', 'charges', 'covers']) {
      moreFlags[name] = state[name].length > 200;
      state[name] = state[name].slice(0, 200);
    }
    render();
  } catch (error) {
    if (turn !== loadCounter) return;
    if (error.status === 401) {
      state = null;
      selectedFund = '';
      simulated = false;
      view.replaceChildren();
      dialog.close();
      const notice = afterAuth ? 'نشست ورود در این صفحه فعال نشد. تنخواه را در تب جدا باز کنید و با رمز خود وارد شوید.' : '';
      await showAuth(api, () => load(true), notice);
      return;
    }
    showDashboard();
    view.innerHTML = '<div class="callout alert">' + escape(error.message) + '</div><div class="toolbar" style="margin-top:10px">' +
      btn('تلاش دوباره', 'reload', 'secondary') + '</div>';
  }
}

function render() {
  if (!state) return;
  const requested = location.hash.slice(1);
  activePage = Object.hasOwn(pages, requested) && (requested !== 'settings' || canFinance()) ? requested : 'dashboard';
  $('#nav').innerHTML = Object.entries(pages).filter(([key]) => key !== 'settings' || canFinance()).map(([key, [label, glyph]]) =>
    '<a href="#' + key + '"' + (key === activePage ? ' aria-current="page"' : '') + '>' + icon(glyph) + '<span>' + label + '</span></a>').join('');
  const username = state.user.name || state.user.email;
  $('#account').innerHTML = '<span class="avatar">' + escape(username[0]) + '</span><div><strong>' + escape(username) + '</strong><small>' +
    escape(simulated ? 'نمای تنخواه‌دار' : roles[state.user.role]) + '</small></div>';
  $('#crumb').textContent = pages[activePage][0] + (state.config.company ? ' · ' + state.config.company : '');
  const funds = state.members.filter(m => m.role !== 'accountant' || m.email === state.target).map(m => [m.email, m.name]);
  $('#top-actions').innerHTML = (canFinance() && funds.length > 1 ? '<label aria-label="انتخاب تنخواه">' +
    select('activeFund', funds, state.target) + '</label>' : '') +
    (state.user.role === 'owner' ? btn(simulated ? 'نمای حسابدار' : 'نمای تنخواه‌دار', 'switch', 'secondary compact') : '') +
    btn('خروج', 'logout', 'secondary compact');
  const views = { dashboard, expenses, charges, covers, settings };
  view.innerHTML = views[activePage]();
}

function heading(title, sub, actions = '') {
  return '<div class="heading"><div><h1>' + title + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div><div class="toolbar">' +
    actions + '</div></div>';
}

const newExpense = () => btn('ثبت هزینه', 'new-expense', 'primary', 'plus');
const newCharge = () => canFinance() ? btn('ثبت شارژ', 'new-charge', 'secondary', 'wallet') : '';
const newCover = () => btn('ساخت و تحویل روکش', 'new-cover', 'secondary', 'folder', state.summary.ready ? '' : 'disabled');
const pager = name => moreFlags[name] ? '<div class="pager">' + btn('نمایش ردیف‌های قدیمی‌تر', 'more', 'soft compact', '', 'data-kind="' + name + '"') + '</div>' : '';

function dashboard() {
  const s = state.summary;
  const metrics = [
    ['مانده قابل مصرف', s.charged - s.spent, 'wallet', 'با کسر هزینه‌های ثبت‌شده'],
    ['مجموع شارژها', s.charged, 'plus', 'شارژ ثبت‌شده توسط حسابدار'],
    ['هزینه‌های ثبت‌شده', s.spent, 'expense', fm(s.approved) + ' تومان تأیید شده'],
  ].map(([label, value, glyph, note]) => '<article class="metric"><div class="metric-head"><span class="tile-icon">' + icon(glyph) + '</span>' + label +
    '</div><strong class="metric-value">' + fm(value) + ' <small>تومان</small></strong><span class="metric-note">' + note + '</span></article>').join('');
  const checkItems = [
    ['فاکتور خرید', 'تصویر یا PDF فاکتور را اضافه کنید.'],
    ['مدرک پرداخت', 'فیش کاغذی یا رسید پرداخت را جداگانه بارگذاری کنید.'],
    ['سقف هر هزینه', state.config.ceiling ? 'کمتر از ' + fm(state.config.ceiling) + ' تومان برای تنخواه‌دار' : 'حسابدار سقف ثبت را تعیین می‌کند.'],
  ].map(([title, description]) => '<div class="check-row">' + icon('check') + '<div><strong>' + title + '</strong><small>' + description + '</small></div></div>').join('');
  const latest = state.expenses.slice(0, 5);
  return heading('نمای کلی تنخواه', 'هزینه‌ها، مانده و روکش‌های همین تنخواه', newCharge() + newExpense()) +
    '<div class="overview">' + metrics + '</div>' +
    (canFinance() && !state.config.ceiling ? '<p class="callout alert" style="margin-bottom:14px">برای شروع، <a href="#settings">سقف ثبت تنخواه‌دار</a> را مشخص کنید.</p>' : '') +
    '<div class="dash-grid">' + section('آخرین هزینه‌ها', latest.length ? expenseTable(latest, true)
      : empty('expense', 'هنوز هزینه‌ای ثبت نشده', 'بعد از شارژ تنخواه می‌توانید اولین هزینه و مدارکش را ثبت کنید.'), link('همه هزینه‌ها', '#expenses', 'secondary compact')) +
    '<aside class="panel rail-panel"><h2>شرایط ثبت هزینه</h2><div class="checks">' + checkItems + '</div></aside></div>' +
    '<div style="margin-top:14px">' + section('روکش‌های تنخواه', '<div class="panel-body">' +
      '<div class="cover-meta"><span><b>' + fm(s.ready) + '</b> هزینه آماده تحویل</span><span><b>' + fm(s.pending) +
      '</b> روکش در انتظار بررسی</span></div></div>', link('مشاهده روکش‌ها', '#covers', 'secondary compact')) + '</div>';
}

function expenseTable(items, compact = false) {
  const heads = compact ? ['شرح هزینه', 'مبلغ (تومان)', 'وضعیت'] : ['تاریخ', 'شرح و دسته', 'مبلغ (تومان)', 'وضعیت', 'مدارک'];
  return table(heads, items.map(r => {
    const label = '<td><button type="button" class="btn compact neutral" data-action="show-expense" data-id="' + r.id + '">' +
      escape(r.description) + '</button><span class="sub">' + escape(r.category_name) + '</span></td>';
    const central = label + '<td class="amount">' + fm(r.amount) + '</td><td>' + badge(r.status) + '</td>';
    return '<tr>' + (compact ? central : '<td class="no-break">' + days(r.date) + '</td>' + central + '<td><button class="btn compact secondary" type="button" data-action="show-expense" data-id="' +
      r.id + '" aria-label="مشاهده مدارک این هزینه">' + icon('attachment') + fm(r.invoice_files.length + 1) + '</button></td>') + '</tr>';
  }).join(''));
}

function expenses() {
  return heading('هزینه‌ها', 'ثبت و پیگیری هزینه‌های تنخواه', newCover() + newExpense()) +
    section('فهرست هزینه‌ها', state.expenses.length ? expenseTable(state.expenses) + pager('expenses')
      : empty('expense', 'هزینه‌ای ثبت نشده', 'فاکتور و مدرک پرداخت را آماده کنید و اولین هزینه را ثبت کنید.', newExpense()));
}

function charges() {
  return heading('شارژهای تنخواه', 'واریزی‌های ثبت‌شده برای این تنخواه', newCharge()) +
    section('گردش شارژها', state.charges.length ? table(['تاریخ', 'روش پرداخت', 'مرجع پرداخت', 'مبلغ (تومان)', 'توضیحات'],
      state.charges.map(r => '<tr><td class="no-break">' + days(r.date) + '</td><td>' + escape(pay[r.method]) + '</td><td>' +
        escape(r.reference) + '</td><td class="amount">' + fm(r.amount) + '</td><td>' + escape(r.description || '—') + '</td></tr>').join('')) + pager('charges')
      : empty('wallet', 'شارژی ثبت نشده', 'پس از ثبت واریز توسط حسابدار، مبلغ به مانده تنخواه اضافه می‌شود.'));
}

function covers() {
  const list = state.covers;
  return heading('روکش و اسناد', 'تحویل مدارک، بررسی حسابدار و بایگانی', newCover()) +
    section('فهرست روکش‌ها', list.length ? table(['شماره روکش', 'تاریخ تحویل', 'تعداد هزینه', 'مبلغ (تومان)', 'وضعیت', 'سند سپیدار', ''],
      list.map(c => '<tr><td>' + fm(c.seq) + '</td><td class="no-break">' + chron(c.created) + '</td><td>' + fm(c.item_count) +
        '</td><td class="amount">' + fm(c.total) + '</td><td>' + badge(c.status) + '</td><td>' +
        (c.voucher_no ? fm(c.voucher_no) : '—') + '</td><td>' + btn('مشاهده', 'show-cover', 'secondary compact', '', 'data-id="' + c.id + '"') + '</td></tr>').join('')) +
      pager('covers') : empty('folder', 'روکشی تحویل داده نشده', 'هزینه‌های آماده را انتخاب کنید تا روکش همراه ضمائم برای حسابدار ارسال شود.'));
}

function settings() {
  const config = state.config;
  const general = section('قواعد تنخواه و شماره سند', '<div class="panel-body"><form data-form="settings"><div class="form-grid">' +
    field('نام مجموعه', input('company', config.company, 'maxlength="100"'), '', true) +
    field('سقف ثبت تنخواه‌دار (تومان)', num('ceiling', config.ceiling), 'تنخواه‌دار فقط مبلغ کمتر از سقف را می‌تواند ثبت کند.', true) +
    field('کد معین تنخواه', input('petty_code', config.petty_code, 'dir="ltr" maxlength="32"')) +
    field('شماره بعدی سند سپیدار', num('next_no', config.next_no)) + '</div>' + submitRow('ذخیره تنظیمات') + '</form></div>');
  const detail = section('کد تفصیلی تنخواه‌دار', '<div class="panel-body"><form data-form="detail">' +
    field('کد تفصیلی برای تنخواه انتخاب‌شده', input('code', state.detail, 'dir="ltr" maxlength="32"')) + submitRow('ذخیره کد تفصیلی') + '</form></div>');
  const cats = '<div class="wide">' + section('دسته‌های هزینه و کد سپیدار', table(['دسته', 'معین', 'تفصیلی', 'وضعیت', ''],
    state.categories.map(c => '<tr><td>' + escape(c.name) + '</td><td><bdi>' + escape(c.code || '—') + '</bdi></td><td><bdi>' +
      escape(c.detail || '—') + '</bdi></td><td>' + (c.active ? 'فعال' : 'غیرفعال') + '</td><td>' +
      btn('ویرایش', 'category', 'secondary compact', '', 'data-id="' + escape(c.id) + '"') + '</td></tr>').join('')),
    btn('افزودن دسته', 'category', 'secondary compact', 'plus')) + '</div>';
  const people = isOwner() ? '<div class="wide">' + section('همکاران', table(['نام', 'ایمیل', 'نقش'],
    state.members.map(m => '<tr><td>' + escape(m.name) + '</td><td><bdi>' + escape(m.email) + '</bdi></td><td>' + escape(roles[m.role]) + '</td></tr>').join('')) +
    '<p class="inline-note">برای ورود همکار جدید، دسترسی‌اش را از بخش اشتراک‌گذاری سایت فعال کنید.</p>',
    btn('افزودن همکار', 'member', 'secondary compact', 'plus')) + '</div>' : '';
  const requests = isOwner() && state.requests.length ? '<div class="wide">' + section('درخواست‌های ثبت‌نام',
    table(['نام','ایمیل','نقش درخواستی',''], state.requests.map(r =>
      '<tr><td>' + escape(r.name) + '</td><td><bdi>' + escape(r.email) + '</bdi></td><td>' +
      escape(roles[r.role]) + '</td><td>' + btn('بررسی و تأیید', 'enrol', 'secondary compact', '', 'data-id="' +
        escape(r.email) + '"') + '</td></tr>').join(''))) + '</div>' : '';
  return heading('تنظیمات حسابداری', 'سقف ثبت، همکاران و نگاشت حساب‌ها') +
    '<div class="settings-grid">' + general + detail + cats + requests + people + '</div>';
}

function submitRow(label, others = '') {
  return '<div class="error-slot" role="alert"></div><div class="dialog-foot">' + others + '<button class="btn primary" type="submit">' + label + '</button></div>';
}

function showDialog(title, body) {
  dialogBody.innerHTML = '<div class="dialog-head"><h2>' + title + '</h2>' +
    '<button type="button" class="btn compact neutral" aria-label="بستن" data-action="close">' + icon('close') +
    '</button></div><div class="dialog-main">' + body + '</div>';
  if (!dialog.open) dialog.showModal();
}

function evidenceLink(file, label) {
  if (!file) return '';
  return '<a class="btn secondary compact" target="_blank" rel="noopener" href="/api/file/' + escape(file.key) + '" title="' +
    escape(file.name) + '">' + icon('attachment') + label + '</a>';
}

function showExpense(row) {
  if (!row) return;
  const edit = !row.cover_id && row.state !== 'void';
  const docs = evidenceLink(row.payment_file, 'مدرک پرداخت') + row.invoice_files.map((f, i) =>
    evidenceLink(f, row.invoice_files.length === 1 ? 'فاکتور' : 'فاکتور ' + fm(i + 1))).join('');
  showDialog('جزئیات هزینه', '<div class="stack"><div class="cover-meta">' + badge(row.status) + '<b>' + fm(row.amount) +
    ' تومان</b><span>' + days(row.date) + '</span></div><div><h3>' + escape(row.description) + '</h3><p>' + escape(row.category_name) +
    ' · ' + escape(pay[row.method]) + (row.reference ? ' · ' + escape(row.reference) : '') + '</p></div>' +
    '<div class="file-links">' + docs + '</div><div class="actions">' +
    (row.cover_id ? btn('مشاهده روکش', 'show-cover', 'secondary', '', 'data-id="' + row.cover_id + '"') : '') +
    (edit ? btn('ویرایش هزینه', 'edit-expense', 'primary', '', 'data-id="' + row.id + '"') +
      btn('لغو هزینه', 'void', 'danger', '', 'data-id="' + row.id + '"') : '') + '</div></div>');
}

function expenseForm(row) {
  const all = state.categories.filter(c => c.active || c.id === row?.category).map(c => [c.id, c.name]);
  const fileInput = (name, multiple = false) => '<input type="file" name="' + name + '" accept=".jpg,.jpeg,.png,.webp,.pdf" ' +
    (multiple ? 'multiple ' : '') + (row ? '' : 'required ') + '>';
  const first = '<label class="upload"><span>' + icon('upload') + '<b>مدرک پرداخت</b></span>' +
    '<small>' + (row ? 'فقط برای جایگزینی، فایل جدید بگذارید.' : 'فیش، رسید انتقال یا رسید کارتخوان') + '</small>' + fileInput('payment') + '</label>';
  const second = '<label class="upload"><span>' + icon('upload') + '<b>فاکتور</b></span>' +
    '<small>' + (row ? 'بارگذاری جدید، فاکتورهای قبلی را جایگزین می‌کند.' : 'یک تا سه تصویر یا فایل PDF') + '</small>' + fileInput('invoice', true) + '</label>';
  const s = state.summary;
  showDialog(row ? 'ویرایش هزینه' : 'ثبت هزینه جدید', '<form data-form="expense" data-op="' + crypto.randomUUID() + '" data-existing="' +
    (row?.id || '') + '" data-rev="' + (row?.rev || '') + '"><div class="callout" style="margin-bottom:12px">مانده قابل مصرف <b>' +
    fm(s.charged - s.spent + (row?.amount || 0)) + ' تومان</b>' + (!canFinance() ? ' · ' + (state.config.ceiling
      ? 'ثبت کمتر از ' + fm(state.config.ceiling) + ' تومان' : 'سقف ثبت هنوز تنظیم نشده') : '') + '</div><div class="form-grid">' +
    field('مبلغ هزینه (تومان)', num('amount', row?.amount)) + field('تاریخ شمسی', dateInput(row?.date || state.today)) +
    field('دسته هزینه', select('category', all, row?.category, 'انتخاب دسته')) +
    field('روش پرداخت', select('method', Object.entries(pay), row?.method || 'transfer')) +
    field('شماره پیگیری پرداخت', input('reference', row?.reference, 'maxlength="100"'), 'برای انتقال بانکی الزامی است.', true) +
    field('شرح هزینه', area('description', row?.description), '', true) + '<div class="wide evidence-grid">' + first + second +
    '</div><small class="wide sub">JPG، PNG، WebP یا PDF · حداکثر ۴ مگابایت برای هر فایل</small></div>' + submitRow('ذخیره هزینه') + '</form>');
}

function chargeForm() {
  showDialog('ثبت شارژ تنخواه', '<form data-form="charge" data-op="' + crypto.randomUUID() + '"><div class="form-grid">' +
    field('مبلغ شارژ (تومان)', num('amount')) + field('تاریخ شمسی', dateInput(state.today)) +
    field('روش پرداخت', select('method', Object.entries(pay), 'transfer')) +
    field('شماره پیگیری یا مرجع داخلی', input('reference', '', 'maxlength="100" required')) +
    field('توضیحات', area('description', '', false), '', true) + '</div>' + submitRow('ثبت شارژ و افزایش مانده') + '</form>');
}

function coverForm() {
  const selected = state.expenses.filter(r => r.status === 'ready');
  if (!selected.length) {
    notify('هزینه آماده تحویل در صفحه جاری وجود ندارد.');
    return;
  }
  showDialog('ساخت و تحویل روکش', '<form data-form="cover" data-op="' + crypto.randomUUID() + '"><p>هزینه‌هایی که می‌خواهید در یک روکش تحویل بدهید انتخاب کنید.</p>' +
    '<div class="stack" style="margin-top:10px">' + selected.map((r, index) =>
      '<label class="cover-line"><input type="checkbox" name="expense" value="' + r.id + '"' + (index < 25 ? ' checked' : '') +
      '> ' + escape(r.description) + ' · <b>' + fm(r.amount) + ' تومان</b></label>').join('') + '</div><p class="sub">حداکثر ۲۵ هزینه در هر روکش</p>' +
    submitRow('تحویل به حسابدار') + '</form>');
}

async function showCover(id) {
  const c = await api('cover/' + id);
  const url = '/api/cover/' + c.id;
  const docs = c.snapshot.items.map(r => '<div class="cover-line"><div><strong>' + escape(r.description) + '</strong><b class="amount">' + fm(r.amount) +
    ' تومان</b></div><p class="sub">' + days(r.date) + ' · ' + escape(r.category_name) + '</p><div class="file-links">' +
    evidenceLink(r.proof, 'مدرک پرداخت') + r.invoices.map((f, i) => evidenceLink(f, r.invoices.length === 1 ? 'فاکتور' : 'فاکتور ' + fm(i + 1))).join('') +
    '</div></div>').join('');
  const print = '<a class="btn secondary" href="' + url + '/print" target="_blank" rel="noopener">' + icon('print') + 'روکش چاپی</a>';
  const outputs = '<div class="actions">' + print + link('روکش و ضمائم (ZIP)', url + '/bundle', 'secondary', 'download') +
    (canFinance() && c.status === 'approved' ? link('سند سپیدار (XLS)', url + '/xls', 'primary', 'download') : '') + '</div>';
  const controls = canFinance() && c.status === 'submitted' ? '<div class="actions">' +
    btn('تأیید و ساخت سند', 'approve', 'primary', 'check', 'data-id="' + c.id + '"') +
    btn('برگشت برای اصلاح', 'return', 'danger', '', 'data-id="' + c.id + '"') + '</div>' : '';
  showDialog('روکش تنخواه ' + fm(c.seq), '<div class="stack"><div class="cover-meta">' + badge(c.status) + '<b>' + fm(c.total) +
    ' تومان</b><span>' + escape(c.snapshot.custodian) + '</span><span>' + chron(c.created) + '</span></div>' +
    (c.reason ? '<p class="callout alert">دلیل برگشت ' + escape(c.reason) + '</p>' : '') + outputs + controls + docs + '</div>');
}

function reviewForm(id, action) {
  const approve = action === 'approved';
  showDialog(approve ? 'تأیید روکش و ساخت سند' : 'برگشت روکش برای اصلاح', '<form data-form="review" data-id="' + id +
    '" data-decision="' + action + '"><div class="form-grid">' + (approve
      ? field('شماره سند سپیدار', num('number', state.config.next_no), 'شماره را با دفتر سپیدار تطبیق دهید.') +
        field('تاریخ شمسی سند', dateInput(state.today)) +
        '<p class="callout wide">هزینه‌ها بدهکار و حساب تنخواه بستانکار می‌شود. مبالغ فایل سپیدار به ریال است.</p>'
      : field('دلیل برگشت به تنخواه‌دار', area('reason'), '', true)) + '</div>' + submitRow(approve ? 'تأیید و ساخت سند' : 'برگشت برای اصلاح',
      btn('بازگشت به روکش', 'show-cover', 'secondary', '', 'data-id="' + id + '"')) + '</form>');
}

function categoryForm(id) {
  const c = state.categories.find(entry => entry.id === id);
  showDialog(c ? 'ویرایش دسته هزینه' : 'افزودن دسته هزینه', '<form data-form="category" data-id="' + escape(c?.id || '') +
    '"><div class="form-grid">' + field('نام دسته', input('name', c?.name, 'required maxlength="80"'), '', true) +
    field('کد معین سپیدار', input('code', c?.code, 'dir="ltr" maxlength="32"')) +
    field('کد تفصیلی سپیدار', input('detail', c?.detail, 'dir="ltr" maxlength="32"')) +
    '<label class="wide"><input name="active" type="checkbox"' + (!c || c.active ? ' checked' : '') +
    '> دسته برای ثبت هزینه فعال باشد</label></div>' + submitRow('ذخیره دسته') + '</form>');
}

function memberForm() {
  showDialog('افزودن همکار', '<form data-form="member"><div class="form-grid">' +
    field('نام همکار', input('name', '', 'required maxlength="80"')) +
    field('نقش', select('role', [['custodian', 'تنخواه‌دار'], ['accountant', 'حسابدار']], 'custodian')) +
    field('ایمیل حساب ChatGPT', input('email', '', 'type="email" dir="ltr" required maxlength="254"'), '', true) +
    '</div>' + submitRow('ذخیره همکار') + '</form>');
}

async function more(kind, button) {
  const before = state[kind].at(-1)?.seq;
  const target = state.target;
  button.disabled = true;
  try {
    const next = await api('history?' + new URLSearchParams({ fund: target, kind, before }));
    if (state.target !== target) return;
    moreFlags[kind] = next.length > 200;
    state[kind].push(...next.slice(0, 200));
    render();
  } finally {
    button.disabled = false;
  }
}

document.addEventListener('click', async event => {
  const control = event.target.closest('[data-action]');
  if (!control) return;
  const { action, id, kind } = control.dataset;
  const r = state?.expenses.find(row => row.id === id);
  try {
    switch (action) {
      case 'reload': await load(); break;
      case 'switch':
        simulated = !simulated;
        selectedFund = '';
        await load();
        break;
      case 'logout':
        await api('auth/logout', {});
        await load();
        break;
      case 'enrol': {
        const pending = state.requests.find(request => request.email === id);
        if (pending) showDialog('تأیید ثبت‌نام', '<form data-form="enrol" data-id="' + escape(pending.email) +
          '"><p>دسترسی «' + escape(roles[pending.role]) + '» برای <b>' + escape(pending.name) + '</b> فعال می‌شود.</p>' +
          submitRow('تأیید دسترسی') + '</form>');
        break;
      }
      case 'close': dialog.close(); break;
      case 'new-expense': expenseForm(); break;
      case 'show-expense': showExpense(r); break;
      case 'edit-expense': expenseForm(r); break;
      case 'new-charge': chargeForm(); break;
      case 'new-cover': coverForm(); break;
      case 'show-cover': await showCover(id); break;
      case 'approve': reviewForm(id, 'approved'); break;
      case 'return': reviewForm(id, 'returned'); break;
      case 'category': categoryForm(id); break;
      case 'member': memberForm(); break;
      case 'more': await more(kind, control); break;
      case 'void':
        if (r) showDialog('لغو هزینه', '<form data-form="void" data-id="' + r.id + '" data-rev="' + r.rev +
          '"><p>با لغو «' + escape(r.description) + '»، مبلغ به مانده قابل مصرف برمی‌گردد و سابقه ثبت حفظ می‌شود.</p>' +
          submitRow('تأیید لغو', btn('انصراف', 'show-expense', 'secondary', '', 'data-id="' + r.id + '"')) + '</form>');
        break;
      default: break;
    }
  } catch (error) {
    notify(error.message);
  }
});

document.addEventListener('change', event => {
  if (event.target.name === 'activeFund') {
    selectedFund = event.target.value;
    load();
  }
});

document.addEventListener('submit', async event => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  const name = form.dataset.form;
  const button = form.querySelector('[type="submit"]');
  const errorBox = form.querySelector('.error-slot');
  errorBox.textContent = '';
  button.disabled = true;
  const data = new FormData(form);
  const body = { ...Object.fromEntries(data), fund: state.target };
  const messages = {
    expense: 'هزینه و مدارک ثبت شد.', charge: 'شارژ ثبت شد و مانده افزایش یافت.', cover: 'روکش و ضمائم به حسابدار تحویل شد.',
    review: form.dataset.decision === 'approved' ? 'روکش تأیید شد. سند سپیدار آماده دانلود است.' : 'روکش برای اصلاح برگشت خورد.',
    settings: 'تنظیمات ذخیره شد.', category: 'دسته ذخیره شد.', detail: 'کد تفصیلی ذخیره شد.', member: 'همکار در برنامه تعریف شد.',
    enrol: 'دسترسی همکار فعال شد.', void: 'هزینه لغو شد.',
  };
  try {
    let result;
    if (name === 'expense') {
      data.set('fund', state.target);
      data.set('id', form.dataset.op);
      data.set('existing', form.dataset.existing);
      data.set('rev', form.dataset.rev);
      data.set('mode', canFinance() ? 'finance' : 'custodian');
      result = await api(name, data);
    } else {
      if (form.dataset.id) body.id = form.dataset.id;
      if (form.dataset.op) body.id = form.dataset.op;
      if (form.dataset.rev) body.rev = form.dataset.rev;
      if (name === 'review') body.action = form.dataset.decision;
      if (name === 'category') body.active = data.has('active');
      if (name === 'cover') body.expenses = data.getAll('expense');
      result = name === 'enrol' ? await api('member/approve', { email: form.dataset.id }) : await api(name, body);
    }
    if (form.closest('dialog') && dialog.open) dialog.close();
    notify(messages[name]);
    if (name === 'cover') location.hash = 'covers';
    await load();
    if (name === 'cover' || name === 'review') await showCover(result.id || form.dataset.id);
  } catch (error) {
    if (errorBox.isConnected) errorBox.textContent = error.message;
    else notify(error.message);
  } finally {
    button.disabled = false;
  }
});

window.addEventListener('hashchange', render);
load();
