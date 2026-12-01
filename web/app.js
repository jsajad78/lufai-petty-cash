import { readCatalog } from './catalog.js';
import { showAuth, showDashboard } from './auth.js';
import { addEvidence, clearEvidencePreviews, connectEvidence, evidencePicker } from './evidence.js';
import { finishTour, tourPage, tourSeen } from './tour.js';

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
const roles = { owner: 'مدیر', accountant: 'حسابدار', custodian: 'تنخواه‌دار' };
const pay = { transfer: 'انتقال بانکی', paper: 'فیش کاغذی', card: 'کارتخوان', cash: 'نقدی' };
const statusLabels = { ready: 'آماده تحویل', correct: 'نیاز به اصلاح', void: 'لغو شده', submitted: 'در انتظار بررسی', approved: 'تأیید شده', returned: 'برگشت خورده', debt: 'بدهی شخصی', flagged: 'خط قرمز' };
const pages = { dashboard: ['نمای کلی', 'home'], expenses: ['هزینه‌ها', 'expense'], charges: ['شارژها', 'wallet'], covers: ['روکش و اسناد', 'folder'], admin: ['پنل مدیریت', 'settings'] };
const paths = {
  home: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  expense: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6m-6 4h6"/>',
  wallet: '<path d="M19 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M3 8h16"/><path d="M21 10h-6a2 2 0 0 0 0 4h6zM16 12h.1"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18"/>',
  settings: '<path d="M5 5v14m7-14v14m7-14v14"/><circle cx="5" cy="9" r="2" fill="currentColor"/><circle cx="12" cy="15" r="2" fill="currentColor"/><circle cx="19" cy="9" r="2" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="3"/>',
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
const fundSelections = new Map();
let loadedFund = '';
let activePage = 'dashboard';
let loadCounter = 0;
let moreFlags = {};
let toastTimeout;
let tourIndex = 0;
let tourOpen = false;
let accounts = [];
let accountsLoaded = false;
let catalogDraft = null;
let catalogLevel = 'subsidiary';
let catalogQuery = '';
let catalogView = 'active';
let exceptionData;
const accountLabels = { general: 'کل', subsidiary: 'معین', detail: 'تفصیلی' };
function sepidarOptions(level, current) {
  const active = accounts.filter(row => row.level === level && !row.archived);
  const options = [['', 'انتخاب از سپیدار'], ...active.map(row => [row.code, row.code + ' · ' + row.name])];
  if (current && !active.some(row => row.code === current)) {
    options.splice(1, 0, [current, current + (accounts.length ? ' · کد قبلی، در فهرست فعال سپیدار نیست' : '')]);
  }
  return options.map(([code, title]) => '<option value="' + escape(code) + '"' +
    (code === current ? ' selected' : '') + '>' + escape(title) + '</option>').join('');
}

const accountPicker = (name, current, level) => '<select name="' + name + '" data-sepidar-level="' + level + '">' +
  sepidarOptions(level, current || '') + '</select>';
function refreshAccountPickers() {
  for (const picker of document.querySelectorAll('[data-sepidar-level]')) {
    picker.innerHTML = sepidarOptions(picker.dataset.sepidarLevel, picker.value);
  }
}
const canFinance = () => state?.user.role === 'owner' || state?.user.role === 'accountant';
const isOwner = () => state?.user.role === 'owner';
const canEnterExpense = () => state?.user.role !== 'accountant';

function currentRoute() {
  const [section, tab] = location.hash.slice(1).split('/');
  const requested = section === 'settings' ? 'admin' : section;
  const page = Object.hasOwn(pages, requested) && (requested !== 'admin' || canFinance()) ? requested : 'dashboard';
  return { page, tab };
}

function fundScope() {
  const { page, tab } = currentRoute();
  return page === 'admin' && tab === 'centers' ? 'centers' : page;
}

const requestedFund = () => fundSelections.get(fundScope()) ?? '';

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
  const fund = requestedFund();
  try {
    const next = await api('state' + (fund ? '?fund=' + encodeURIComponent(fund) : ''));
    if (turn !== loadCounter) return;
    if (fund !== requestedFund()) return load(afterAuth);
    state = next;
    loadedFund = fund;
    showDashboard();
    for (const name of ['expenses', 'charges', 'covers']) {
      moreFlags[name] = state[name].length > 200;
      state[name] = state[name].slice(0, 200);
    }
    render();
    if (!dialog.open && !tourSeen(state.user.role)) showTour(0);
  } catch (error) {
    if (turn !== loadCounter) return;
    if (error.status === 401) {
      state = null;
      accounts = [];
      accountsLoaded = false;
      fundSelections.clear();
      loadedFund = '';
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
  activePage = currentRoute().page;
  $('#nav').innerHTML = Object.entries(pages).filter(([key]) => key !== 'admin' || canFinance()).map(([key, [label, glyph]]) =>
    '<a href="#' + key + '"' + (key === activePage ? ' aria-current="page"' : '') + '>' + icon(glyph) + '<span>' + label + '</span></a>').join('');
  const username = state.user.name || state.user.email;
  $('#account').innerHTML = '<span class="avatar" aria-hidden="true">' + escape(username[0]) + '</span><div><strong>' + escape(username) + '</strong><small>' +
    escape(roles[state.user.role]) + '</small></div>';
  $('#crumb').textContent = pages[activePage][0] + (state.config.company ? ' · ' + state.config.company : '');
  $('#top-actions').innerHTML = btn('راهنما', 'tour', 'secondary compact') + btn('خروج', 'logout', 'secondary compact');
  const views = { dashboard, expenses, charges, covers, admin: settings };
  view.innerHTML = views[activePage]();
  const filter = view.querySelector('[data-admin-filter]');
  if (filter) {
    const refresh = () => {
      admin.section = filter.elements.section.value;
      admin.query = filter.elements.q.value;
      admin.page = 0;
      refreshAdmin();
    };
    filter.addEventListener('submit', event => { event.preventDefault(); refresh(); });
    filter.elements.section.addEventListener('change', refresh);
    refreshAdmin();
  }
}

function heading(title, sub, actions = '') {
  return '<div class="heading"><div><h1>' + title + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div><div class="toolbar">' +
    actions + '</div></div>';
}

const fundMembers = () => state.members.filter(member => member.role === 'custodian' || member.has_fund_history);
const chargeRecipients = () => fundMembers().filter(member => member.active);
const fundOptions = members => members.map(member => [member.email, member.name]);

function fundCaption(text) {
  const fund = canFinance() && fundMembers().find(member => member.email === state.target);
  return fund ? text + ' · تنخواه ' + escape(fund.name) : text;
}

function fundFilter() {
  if (!canFinance()) return '';
  const funds = fundMembers();
  return funds.length > 1 ? '<div class="fund-filter">' +
    field('تنخواه‌دار', select('fundFilter', fundOptions(funds), state.target)) + '</div>' : '';
}

const newExpense = () => canEnterExpense() ? btn('ثبت هزینه', 'new-expense', 'primary', 'plus') : '';
const canDeclare = () => state.user.role !== 'accountant' && state.target === state.user.email;
const newWithdrawal = () => canDeclare() ? btn('اعلام برداشت شخصی', 'new-withdrawal', 'secondary', 'wallet') : '';
const availableCash = () => state.summary.charged - state.summary.spent - state.summary.personal;
const newCharge = () => canFinance() && chargeRecipients().length ? btn('ثبت شارژ', 'new-charge', 'secondary', 'wallet') : '';
const newCover = () => canEnterExpense() ? btn('ساخت و تحویل روکش', 'new-cover', 'secondary', 'folder', state.summary.ready ? '' : 'disabled') : '';
const coverNumber = cover => cover.number ?? cover.seq;
const pager = name => moreFlags[name] ? '<div class="pager">' + btn('نمایش ردیف‌های قدیمی‌تر', 'more', 'soft compact', '', 'data-kind="' + name + '"') + '</div>' : '';

function fundsOverview() {
  const funds = state.funds ?? [];
  if (!funds.length) return '';
  if (!canFinance()) {
    const fund = funds[0];
    return '<article class="my-fund"><span class="my-fund-id"><span class="fund-avatar">' + escape(fund.name[0] || 'ت') +
      '</span><span><strong>' + escape(fund.name) + '</strong><small>' + (fund.detail ? 'تفصیلی ' + escape(fund.detail) : 'کد تفصیلی تعیین نشده') +
      '</small></span></span><span class="my-fund-balance"><small>مانده قابل مصرف</small><b>' + fm(fund.balance) +
      ' <span>ریال</span></b></span>' + (fund.pending ? '<span class="pill submitted">' + fm(fund.pending) + ' روکش در انتظار</span>' : '') + '</article>';
  }
  const cards = funds.map(fund => {
    const active = fund.email === state.target;
    const chips = [
      fund.pending ? '<span class="pill submitted">' + fm(fund.pending) + ' در انتظار</span>' : '',
      fund.ready ? '<span class="pill">' + fm(fund.ready) + ' آماده تحویل</span>' : '',
      fund.personal ? '<span class="pill returned">' + fm(fund.personal) + ' برداشت باز</span>' : '',
    ].join('');
    return '<button type="button" class="fund-card' + (active ? ' is-active' : '') + '" data-action="pick-fund" data-id="' +
      escape(fund.email) + '"' + (active ? ' aria-current="true"' : '') + '>' +
      '<span class="fund-head"><span class="fund-avatar">' + escape(fund.name[0] || 'ت') + '</span><span class="fund-title"><strong>' +
      escape(fund.name) + '</strong><small>' + (fund.detail ? 'تفصیلی ' + escape(fund.detail) : 'بدون تفصیلی') +
      (fund.centers ? ' · ' + fm(fund.centers) + ' مرکز هزینه' : '') + '</small></span>' +
      (active ? '<span class="fund-flag">انتخاب‌شده</span>' : '') + '</span>' +
      '<span class="fund-balance"><small>مانده</small><b>' + fm(fund.balance) + '</b><span>ریال</span></span>' +
      '<span class="fund-stats"><span><small>شارژ</small>' + fm(fund.charged) + '</span><span><small>پرداخت</small>' +
      fm(fund.spent) + '</span><span><small>آخرین فعالیت</small>' + (fund.last_at ? chron(fund.last_at) : '—') + '</span></span>' +
      (chips ? '<span class="fund-chips">' + chips + '</span>' : '') + '</button>';
  }).join('');
  return '<section class="funds-block"><div class="funds-head"><h2>تنخواه‌داران</h2><span>' + fm(funds.length) +
    ' تنخواه فعال</span></div><div class="fund-grid">' + cards + '</div></section>';
}

function dashboard() {
  const s = state.summary;
  const followUp = canFinance() ? state.followUp : s;
  const metrics = [
    ['مانده قابل مصرف', availableCash(), 'wallet', 'با کسر پرداخت‌ها و برداشت‌های باز'],
    ['مجموع شارژها', s.charged, 'plus', 'شارژ ثبت‌شده توسط حسابدار'],
    ['پرداخت‌های ثبت‌شده', s.spent, 'expense', fm(s.approved) + ' ریال هزینه تأییدشده'],
  ].map(([label, value, glyph, note]) => '<article class="metric"><div class="metric-head"><span class="tile-icon">' + icon(glyph) + '</span>' + label +
    '</div><strong class="metric-value">' + fm(value) + ' <small>ریال</small></strong><span class="metric-note">' + note + '</span></article>').join('');
  const checkItems = [
    ['فاکتور خرید', state.config.receipt_only_limit
      ? 'تا ' + fm(state.config.receipt_only_limit) + ' ریال، ثبت فقط با فیش مجاز است.'
      : 'فاکتور یا پیش‌فاکتور تأییدشده را اضافه کنید.'],
    ['مدرک پرداخت', 'فیش کاغذی یا رسید پرداخت را جداگانه بارگذاری کنید.'],
    ['سقف هر هزینه', state.config.ceiling ? 'کمتر از ' + fm(state.config.ceiling) + ' ریال برای تنخواه‌دار' : 'مدیر سقف ثبت را تعیین می‌کند.'],
    ...(state.config.auto_cover_balance ? [['بستن خودکار روکش', 'وقتی مانده کمتر از ' + fm(state.config.auto_cover_balance) + ' ریال شود.']] : []),
  ].map(([title, description]) => '<div class="check-row">' + icon('check') + '<div><strong>' + title + '</strong><small>' + description + '</small></div></div>').join('');
  const latest = state.expenses.slice(0, 5);
  return heading(canFinance() ? 'نمای کلی تنخواه‌ها' : 'تنخواه من',
    canFinance() ? 'وضعیت همه تنخواه‌داران در یک نگاه · برای دیدن هر تنخواه، کارت همان شخص را انتخاب کنید'
      : fundCaption('مانده، هزینه‌ها و روکش‌های من'),
    newCharge() + newWithdrawal() + newExpense()) +
    fundsOverview() + '<div class="overview">' + metrics + '</div>' + reviewQueue() +
    '<div class="review-inbox">' + section('خط قرمزها و برداشت‌های شخصی',
      '<div class="panel-body cover-meta"><span><b>' + fm(followUp.flagged) + '</b> ردیف خط قرمز</span><span><b>' + fm(followUp.personal) +
      '</b> ریال برداشت شخصی در انتظار وصول</span></div>',
      btn('مشاهده و پیگیری', 'exceptions', 'secondary compact')) + '</div>' +
    (isOwner() && !state.config.ceiling ? '<p class="callout alert" style="margin-bottom:14px">برای شروع، <a href="#admin/rules">سقف ثبت تنخواه‌دار</a> را مشخص کنید.</p>' : '') +
    '<div class="dash-grid">' + section('آخرین هزینه‌ها', latest.length ? expenseTable(latest, true)
      : empty('expense', 'هنوز هزینه‌ای ثبت نشده', 'بعد از شارژ تنخواه می‌توانید اولین هزینه و مدارکش را ثبت کنید.'), link('همه هزینه‌ها', '#expenses', 'secondary compact')) +
    '<aside class="panel rail-panel"><h2>شرایط ثبت هزینه</h2><div class="checks">' + checkItems + '</div></aside></div>' +
    '<div style="margin-top:14px">' + section('روکش‌های تنخواه', '<div class="panel-body">' +
      '<div class="cover-meta"><span><b>' + fm(s.ready) + '</b> هزینه آماده تحویل</span><span><b>' + fm(s.pending) +
      '</b> روکش در انتظار بررسی</span></div></div>', link('مشاهده روکش‌ها', '#covers', 'secondary compact')) + '</div>';
}

function reviewQueue() {
  if (!canFinance() || !state.reviewQueue.length) return '';
  const entries = state.reviewQueue.map(c => '<li><div><b>' + escape(c.name) + '</b><small>روکش ' +
    fm(coverNumber(c)) + ' · ' + fm(c.total) + ' ریال</small></div>' +
    btn('بررسی', 'show-cover', 'secondary', '', 'data-id="' + c.id + '"') + '</li>').join('');
  return '<div class="review-inbox">' + section('کارتابل روکش‌ها', '<ul class="inbox-list">' + entries + '</ul>') + '</div>';
}

function expenseTable(items, compact = false) {
  const heads = compact ? ['شرح هزینه', 'مبلغ (ریال)', 'وضعیت'] : ['تاریخ هزینه', 'تاریخ ثبت', 'شرح و دسته', 'مبلغ (ریال)', 'وضعیت', 'مدارک'];
  const desktopTable = table(heads, items.map(r => {
    const label = '<td><button type="button" class="btn compact neutral" data-action="show-expense" data-id="' + r.id + '">' +
      escape(r.description) + '</button><span class="sub">' + escape(r.category_name) + (r.center_name ? ' · ' + escape(r.center_name) : '') + '</span></td>';
    const central = label + '<td class="amount">' + fm(r.amount) + '</td><td>' + badge(r.status) + '</td>';
    return '<tr>' + (compact ? central : '<td class="no-break">' + days(r.date) + '</td><td class="no-break">' + chron(r.created) + '</td>' + central + '<td><button class="btn compact secondary" type="button" data-action="show-expense" data-id="' +
      r.id + '" aria-label="مشاهده مدارک این هزینه">' + icon('attachment') + fm(r.invoice_files.length + 1) + '</button></td>') + '</tr>';
  }).join(''));
  const cards = items.map(r => '<li><button type="button" data-action="show-expense" data-id="' + r.id + '">' +
    '<div><strong>' + escape(r.description) + '</strong><small>' + escape(r.category_name) + ' · ' + days(r.date) +
    '</small></div><div><b>' + fm(r.amount) + ' ریال</b>' + badge(r.status) + '</div></button></li>').join('');
  return '<div class="wide-list">' + desktopTable + '</div><ul class="mobile-list">' + cards + '</ul>';
}

function expenses() {
  return heading('هزینه‌ها', fundCaption('گردش هزینه‌ها و مدارک'), newCover() + newWithdrawal() + newExpense()) + fundFilter() +
    section('فهرست هزینه‌ها', state.expenses.length ? expenseTable(state.expenses) + pager('expenses')
      : empty('expense', 'هزینه‌ای ثبت نشده', canEnterExpense() ? 'مدرک پرداخت را با دوربین یا از گالری اضافه کنید.' : 'هزینه‌ها پس از ثبت توسط تنخواه‌دار اینجا دیده می‌شوند.', newExpense()));
}

function charges() {
  return heading('شارژهای تنخواه', fundCaption('واریزی‌های ثبت‌شده'), newCharge()) + fundFilter() +
    section('گردش شارژها', state.charges.length ? table(['تاریخ', 'روش پرداخت', 'مبلغ (ریال)', 'توضیحات'],
      state.charges.map(r => '<tr><td class="no-break">' + days(r.date) + '</td><td>' + escape(pay[r.method]) + '</td><td class="amount">' +
        fm(r.amount) + '</td><td>' + escape(r.description || '—') + '</td></tr>').join('')) + pager('charges')
      : empty('wallet', 'شارژی ثبت نشده', 'پس از ثبت واریز توسط حسابدار، مبلغ به مانده تنخواه اضافه می‌شود.'));
}

function sepidarAction(cover, compact = false) {
  if (cover.status === 'approved' && cover.voucher_no) {
    return canFinance() ? link('دانلود سند سپیدار (XLS)', '/api/cover/' + cover.id + '/xls',
      'primary' + (compact ? ' compact' : ''), 'download') : '<span class="sub">سند شماره ' + fm(cover.voucher_no) + '</span>';
  }
  if (cover.status === 'submitted') {
    return canFinance() ? btn('بررسی پیش‌نویس سند', 'approve', 'primary' + (compact ? ' compact' : ''),
      'check', 'data-id="' + cover.id + '"') :
      '<span class="sub">در انتظار تأیید حسابدار</span>';
  }
  return '<span class="sub">' + (cover.status === 'approved' ? 'بدون ردیف پذیرفته‌شده' : 'در انتظار اصلاح روکش') + '</span>';
}

function covers() {
  const list = state.covers;
  const items = list.map(c => '<tr><td>' + fm(coverNumber(c)) + '</td><td class="no-break">' + chron(c.created) + '</td><td>' + fm(c.item_count) +
    '</td><td class="amount">' + fm(c.total) + '</td><td>' + badge(c.status) + '</td><td>' + sepidarAction(c, true) +
    '</td><td>' + btn('مشاهده روکش', 'show-cover', 'secondary compact', '', 'data-id="' + c.id + '"') + '</td></tr>').join('');
  const cards = list.map(c => '<li><button type="button" data-action="show-cover" data-id="' + c.id +
    '"><div><strong>روکش ' + fm(coverNumber(c)) + '</strong><small>' + fm(c.item_count) + ' هزینه · ' + chron(c.created) +
    '</small></div><div><b>' + fm(c.total) + ' ریال</b>' + badge(c.status) + '</div></button><div class="cover-mobile-output">' +
    sepidarAction(c, true) + '</div></li>').join('');
  return heading('روکش و اسناد', fundCaption('خروجی سپیدار برای ردیف‌های پذیرفته‌شده'), newCover()) + fundFilter() +
    section('فهرست روکش‌ها', list.length ? '<div class="wide-list">' +
      table(['شماره روکش', 'تاریخ تحویل', 'تعداد هزینه', 'مبلغ (ریال)', 'وضعیت', 'سند سپیدار', ''], items) +
      '</div><ul class="mobile-list">' + cards + '</ul>' + pager('covers') :
      empty('folder', 'روکشی تحویل داده نشده', canEnterExpense() ? 'هزینه‌های آماده را انتخاب کنید تا روکش همراه ضمائم برای حسابدار ارسال شود.' : 'روکش‌های تحویل‌شده در کارتابل بررسی ظاهر می‌شوند.'));
}

function settings() {
  const tabs = {
    ...(isOwner() ? { admin: ['مدیریت داده‌ها', 'ویرایش و حذف اطلاعات هر بخش', 'list'] } : {}),
    people: ['کاربران', isOwner() && state.requests.length ? fm(state.requests.length) + ' درخواست در انتظار تأیید' : 'تعریف تنخواه‌دار و تفصیلی او', 'check'],
    ...(isOwner() ? { rules: ['قواعد ثبت', 'سقف هزینه، فاکتور و تحویل روکش', 'expense'] } : {}),
    accounts: ['حساب‌های سپیدار', isOwner() ? 'حساب تنخواه، دسته‌های هزینه و کدینگ' : 'تعریف معین‌ها و کدهای تفصیلی', 'folder'],
    ...(isOwner() ? { centers: ['مراکز هزینه', 'تعریف مرکز و تخصیص به تنخواه', 'list'] } : {}),
  };
  const requested = location.hash.split('/')[1];
  const active = Object.hasOwn(tabs, requested) ? requested : Object.keys(tabs)[0];
  const navigation = '<div class="settings-menu" role="navigation" aria-label="بخش‌های تنظیمات">' +
    Object.entries(tabs).map(([key, [title, description, glyph]]) =>
      '<a href="#admin/' + key + '"' + (key === active ? ' aria-current="page"' : '') +
      '><span class="settings-icon">' + icon(glyph) + '</span><span><strong>' + title +
      '</strong><small>' + description + '</small></span></a>').join('') + '</div>';
  const panels = { rules: registrationRules, accounts: isOwner() ? accountingSettings : detailSettings, centers: centersPanel, people: peopleSettings, admin: adminPanel };
  return '<div class="settings-page">' + heading(isOwner() ? 'پنل مدیریت زریال' : 'مدیریت تنخواه‌داران', '') + navigation +
    '<div class="settings-content">' + panels[active]() + '</div></div>';
}

const adminSections = {
  expenses: 'هزینه‌ها',
  charges: 'شارژها',
  covers: 'روکش‌ها و اسناد',
  withdrawals: 'برداشت‌ها',
  attachments: 'ضمائم',
  members: 'کاربران',
  requests: 'درخواست‌های عضویت',
  categories: 'دسته‌های هزینه',
  centers: 'مراکز هزینه',
  accounts: 'کدینگ سپیدار',
  details: 'تفصیلی تنخواه‌دارها',
};

const adminNotice = {
  expenses: 'هزینه و سابقه ویرایش آن حذف می‌شوند. برای هزینه‌های داخل روکش، ابتدا ردیف‌ها را با حذف همان روکش آزاد کنید.',
  charges: 'حذف شارژ، مانده تنخواه را کاهش می‌دهد.',
  covers: 'روکش و سند آن حذف می‌شوند و هزینه‌ها برای اصلاح آزاد می‌شوند. اگر خروجی را در سپیدار وارد کرده‌اید، سند سپیدار را هم بررسی کنید.',
  withdrawals: 'برداشت و وضعیت برگشت وجه آن حذف می‌شوند.',
  attachments: 'فایل از بایگانی حذف می‌شود. برای فایل‌های استفاده‌شده، ابتدا وابستگی را برطرف کنید.',
  members: 'دسترسی کاربر قطع می‌شود. حساب دارای سابقه مالی غیرفعال می‌شود تا سوابق حفظ شوند.',
  requests: 'درخواست ثبت‌نام حذف می‌شود و شخص می‌تواند دوباره درخواست بدهد.',
  categories: 'دسته دارای سابقه غیرفعال می‌شود و سوابق آن حفظ می‌شوند.',
  centers: 'مرکز دارای سابقه غیرفعال می‌شود و سوابق آن حفظ می‌شوند.',
  accounts: 'حساب از فهرست فعال خارج می‌شود. حساب‌های دارای وابستگی باید ابتدا از تنظیمات جدا شوند.',
  details: 'ارتباط این کد تفصیلی با تنخواه‌دار حذف می‌شود.',
};

const admin = { section: 'expenses', query: '', page: 0, items: [], turn: 0 };

function adminPanel() {
  const panel = section('مدیریت داده‌ها', '<div class="panel-body"><form data-admin-filter class="form-grid">' +
    field('بخش', select('section', Object.entries(adminSections), admin.section)) +
    '<div class="admin-search-field"><label for="admin-search">جست‌وجو</label><div class="actions admin-search">' +
    input('q', admin.query, 'id="admin-search" type="search" maxlength="120" placeholder="نام، شرح یا کد"') +
    '<button class="btn secondary" type="submit">جست‌وجو</button></div></div></form></div>' +
    '<div data-admin-list aria-live="polite"></div>');
  return '<div class="admin-pane">' + panel + '</div>';
}

function adminTitle(row) {
  if (admin.section === 'covers') return 'روکش شماره ' + fm(coverNumber(row));
  return row.name || row.description || row.reference || row.person || row.id;
}

function adminMeta(row) {
  const pieces = [];
  if (row.person) pieces.push(row.person);
  if (row.date) pieces.push(days(row.date));
  if (row.role && admin.section !== 'requests') pieces.push(roles[row.role]);
  if (row.status) pieces.push(statusLabels[row.status] || row.status);
  if (row.state) pieces.push(statusLabels[row.state] || row.state);
  if (row.code) pieces.push(row.code);
  if (row.amount != null || row.total != null) pieces.push(fm(row.amount ?? row.total) + ' ریال');
  if (row.voucher_no != null) pieces.push('سند ' + fm(row.voucher_no));
  if (row.active != null) pieces.push(row.active ? 'فعال' : 'غیرفعال');
  if (row.archived) pieces.push('بایگانی‌شده');
  if (admin.section === 'members' || admin.section === 'requests') pieces.push(row.username || row.id);
  return pieces.map(escape).join(' · ');
}

async function refreshAdmin() {
  const target = view.querySelector('[data-admin-list]');
  if (!target || !isOwner()) return;
  const call = ++admin.turn;
  target.innerHTML = '<p class="panel-body sub">در حال بارگیری…</p>';
  const query = new URLSearchParams({ section: admin.section, q: admin.query, page: admin.page });
  try {
    const data = await api('admin/records?' + query);
    if (call !== admin.turn || !target.isConnected) return;
    if (!data.items.length && admin.page) {
      admin.page--;
      return refreshAdmin();
    }
    admin.items = data.items;
    const records = data.items.map(row => {
      const flags = 'data-id="' + escape(row.id) + '"';
      const editable = admin.section !== 'requests';
      const removable = row.role !== 'owner' && !row.archived;
      const edit = editable ? btn(row.archived ? 'بازیابی' : 'ویرایش', 'admin-edit', 'secondary compact', '', flags) : '';
      const remove = removable ? btn('حذف', 'admin-delete', 'danger compact', '', flags) : '';
      const other = admin.section === 'covers' ? btn('مشاهده', 'show-cover', 'neutral compact', '', flags) +
        (row.status === 'approved' ? btn('بازگشایی', 'admin-reopen', 'neutral compact', '', flags) : '') :
        admin.section === 'attachments' ? evidenceLink({ key: row.id, name: row.name }, 'مشاهده') :
        admin.section === 'requests' ? btn('تأیید عضویت', 'enrol', 'secondary compact', '', flags) : '';
      return '<tr><td><strong>' + escape(adminTitle(row)) + '</strong><small class="sub">' + adminMeta(row) +
        '</small></td><td><div class="actions">' + other + edit + remove + '</div></td></tr>';
    }).join('');
    target.innerHTML = (records ? table(['مورد','عملیات'], records) : '<p class="panel-body sub">موردی پیدا نشد.</p>') +
      '<div class="actions admin-pagination">' +
      (admin.page ? btn('قبلی', 'admin-page', 'secondary compact', '', 'data-id="' + (admin.page - 1) + '"') : '') +
      (data.more ? btn('بعدی', 'admin-page', 'secondary compact', '', 'data-id="' + (admin.page + 1) + '"') : '') + '</div>';
  } catch (error) {
    if (call === admin.turn && target.isConnected) target.innerHTML = '<p class="panel-body callout alert">' + escape(error.message) + '</p>';
  }
}

function adminConfirm(id, operation) {
  const row = admin.items.find(item => item.id === id);
  if (!row) return;
  const reopen = operation === 'reopen';
  const label = reopen ? 'بازگشایی روکش' : 'حذف مورد';
  const note = reopen ? 'روکش به کارتابل بررسی برمی‌گردد و می‌توانید سند آن را دوباره تنظیم کنید. اگر سند قبلاً در سپیدار ثبت شده، آن را هم بررسی کنید.' :
    adminNotice[admin.section];
  showDialog(label, '<form data-form="admin-record" data-id="' + escape(id) + '" data-section="' + admin.section +
    '" data-operation="' + operation + '"><p><b>' + escape(adminTitle(row)) + '</b></p><p class="callout alert">' + note +
    '</p><label><input type="checkbox" name="confirm" required> تأیید ' + label + '</label>' + submitRow(label) + '</form>');
}

async function editAdminRecord(id) {
  const row = admin.items.find(item => item.id === id);
  if (!row) return;
  switch (admin.section) {
    case 'expenses': {
      if (row.cover_id) throw new Error('این هزینه در روکش است. از بخش روکش‌ها، با حذف روکش ردیف‌ها را برای اصلاح آزاد کنید.');
      if (row.state === 'void') throw new Error('این هزینه لغوشده است. می‌توانید آن را حذف کنید.');
      const currentFund = row.custodian === state.target ? state : await api('state?fund=' + encodeURIComponent(row.custodian));
      expenseForm(row, currentFund);
      return;
    }
    case 'categories': categoryForm(row.id); return;
    case 'details': fundDetailForm(row.id); return;
    case 'accounts':
      accounts = await api('catalog?all=1');
      accountsLoaded = true;
      accountForm(row.archived ? 'restore' : 'edit', row.level, row.code);
      return;
  }
  const name = (label, key = 'name', length = 80) => field(label, input(key, row[key], 'maxlength="' + length + '" required'));
  const description = field('شرح', area('description', row.description, admin.section === 'withdrawals'), '', true);
  const active = '<label class="wide"><input type="checkbox" name="active"' + (row.active ? ' checked' : '') + '> فعال</label>';
  const amount = field('مبلغ (ریال)', num('amount', row.amount));
  const forms = {
    charges: () => amount + field('تاریخ شارژ', dateInput(row.date)) +
      field('روش پرداخت', select('method', Object.entries(pay), row.method)) + description,
    covers: () => field('شماره روکش', num('number', coverNumber(row))) +
      (row.voucher_no ? field('شماره سند سپیدار', num('voucher_no', row.voucher_no)) +
        field('تاریخ سند سپیدار', input('voucher_date', row.voucher_date, 'dir="ltr" required')) : ''),
    withdrawals: () => amount + field('تاریخ برداشت', dateInput(row.date)) + description +
      field('جایگزینی فیش برداشت', '<input type="file" name="payment" accept="image/*,application/pdf">', '', true),
    attachments: () => name('نام فایل', 'name', 180),
    centers: () => name('نام مرکز هزینه', 'name', 120) + name('کد مرکز', 'code', 32) + active,
    members: () => name('نام کاربر') + (row.role === 'owner' ? '' :
      field('نقش', select('role', [['custodian','تنخواه‌دار'],['accountant','حسابدار']], row.role)) + active),
  };
  if (!Object.hasOwn(forms, admin.section)) return;
  showDialog('ویرایش مورد', '<form data-form="admin-record" data-id="' + escape(id) + '" data-section="' + admin.section +
    '" data-operation="edit"><div class="form-grid">' + forms[admin.section]() + '</div>' + submitRow('ذخیره تغییرات') + '</form>');
}

function registrationRules() {
  const config = state.config;
  return section('ثبت هزینه و مدارک', '<div class="panel-body"><form data-form="settings"><div class="form-grid">' +
    (isOwner() ? field('نام شرکت', input('company', config.company, 'maxlength="100"'), '', true) : '') +
    field('سقف مبلغ هر هزینه (ریال)', num('ceiling', config.ceiling),
      'مبلغ هزینه باید کمتر از سقف باشد. صفر یعنی ثبت هزینه موقتاً بسته است.', true) +
    field('تا چه مبلغی فیش کافی است؟ (ریال)', num('receipt_only_limit', config.receipt_only_limit),
      'برای هزینه‌های بیشتر، فاکتور هم لازم است. صفر یعنی فاکتور برای همه هزینه‌ها لازم است.', true) +
    field('حد مانده برای تحویل خودکار روکش (ریال)', num('auto_cover_balance', config.auto_cover_balance),
      'وقتی مانده کمتر از این مبلغ شود، روکش به حسابدار تحویل داده می‌شود. صفر یعنی تحویل دستی.', true) +
    '</div>' + submitRow('ذخیره قواعد ثبت') + '</form></div>', '',
    'مدرک پرداخت برای هر هزینه لازم است.');
}

function accountingSettings() {
  if (!accountsLoaded) {
    accountsLoaded = true;
    api('catalog').then(rows => {
      if (!canFinance()) return;
      accounts = rows;
      refreshAccountPickers();
    }).catch(() => { accountsLoaded = false; });
  }
  const config = state.config;
  const general = section('حساب و شماره سند تنخواه', '<div class="panel-body"><form data-form="settings"><div class="form-grid">' +
    field('حساب تنخواه در سپیدار', accountPicker('petty_code', config.petty_code, 'subsidiary'), 'حساب بستانکار در سند هزینه‌های تنخواه') +
    field('شماره سند بعدی', num('next_no', config.next_no), 'با آخرین شماره ثبت‌شده در سپیدار تطبیق دهید.') +
    '</div>' + submitRow('ذخیره تنظیمات سند') + '</form></div>');
  const cats = section('دسته‌های هزینه', table(['دسته', 'حساب معین', 'تفصیلی', 'وضعیت', ''],
    state.categories.map(c => '<tr><td>' + escape(c.name) + '</td><td><bdi>' + escape(c.code || 'هنگام بررسی') +
      '</bdi></td><td><bdi>' + escape(c.detail || '—') + '</bdi></td><td>' + (c.active ? 'فعال' : 'غیرفعال') + '</td><td>' +
      btn('ویرایش', 'category', 'secondary compact', '', 'data-id="' + escape(c.id) + '" aria-label="ویرایش ' + escape(c.name) + '"') +
      '</td></tr>').join('')), btn('افزودن دسته', 'category', 'secondary compact', 'plus'));
  return general + ledgerCustodiansPanel() + fundDetailsPanel() + cats + catalogPanel();
}

function peopleSettings() {
  const requests = state.requests.length ? section('درخواست‌های ثبت‌نام',
    table(['نام','ایمیل',''], state.requests.map(r =>
      '<tr><td>' + escape(r.name) + '</td><td><bdi>' + escape(r.email) + '</bdi></td><td>' + btn('تعیین نقش و تأیید', 'enrol', 'secondary compact', '', 'data-id="' +
        escape(r.email) + '"') + '</td></tr>').join(''))) : '';
  return requests + section('تنخواه‌داران و همکاران', table(['نام', 'نام کاربری', 'نقش', 'تفصیلی'], state.members.map(m =>
    '<tr><td>' + escape(m.name) + '</td><td><bdi>' + escape(m.username || '—') + '</bdi></td><td>' +
    escape(roles[m.role]) + '</td><td><bdi>' + escape(m.detail || '—') + '</bdi></td></tr>').join('')) +
    '<p class="inline-note">تنخواه‌دار را با نام کاربری و رمز دلخواه بسازید و کد تفصیلی و مرکز هزینه‌اش را همان‌جا ثبت کنید.</p>',
    btn('افزودن تنخواه‌دار', 'member', 'secondary compact', 'plus'));
}

function ledgerCustodiansPanel() {
  const roster = state.ledgerCustodians ?? [];
  if (!roster.length) return '';
  const rows = roster.map(entry => '<tr><td>' + escape(entry.name) + '</td><td><bdi>' + escape(entry.code) + '</bdi></td><td>' +
    (entry.member ? escape(entry.member) : '<span class="sub">بدون تنخواه در اپ</span>') + '</td></tr>').join('');
  return section('تنخواه‌دارهای دفاتر ۱۴۰۵', table(['تنخواه‌دار', 'کد تفصیلی سپیدار', 'تنخواه متصل'], rows),
    '', 'کد تفصیلی هر تنخواه‌دار خودکار از دفاتر خوانده و به همان نام در برنامه وصل می‌شود؛ اتصال دستی لازم نیست.');
}

function fundDetailsPanel() {
  const funds = state.members.filter(member => member.role === 'custodian' || member.has_fund_history);
  const entries = funds.map(member => '<tr><td><strong>' + escape(member.name) + '</strong><small class="sub fund-address"><bdi>' +
    escape(member.email) + '</bdi></small></td><td><bdi>' + escape(member.detail || 'تعیین نشده') + '</bdi></td><td>' +
    btn(member.detail ? 'ویرایش' : 'تعیین کد', 'fund-detail', 'secondary compact', '', 'data-id="' + escape(member.email) +
      '" aria-label="' + escape((member.detail ? 'ویرایش کد ' : 'تعیین کد ') + member.name) + '"') + '</td></tr>').join('');
  return section('کد تفصیلی تنخواه‌داران', entries ?
    table(['تنخواه‌دار', 'کد تفصیلی سپیدار', ''], entries) :
    '<p class="inline-note">هنوز تنخواه‌داری تعریف نشده است.</p>',
    '', 'کد سپیدار هر نفر را در ردیف خودش ذخیره کنید.');
}

function fundDetailForm(address) {
  const member = state.members.find(person => person.email === address && person.role !== 'accountant');
  if (!member) return;
  showDialog('کد تفصیلی ' + escape(member.name),
    '<form data-form="detail" data-fund="' + escape(member.email) + '"><p class="sub"><bdi>' + escape(member.email) +
    '</bdi></p>' + field('کد تفصیلی سپیدار', accountPicker('code', member.detail, 'detail'),
      'تفصیلی همین شخص را از فهرست سپیدار انتخاب کنید.') + submitRow('ذخیره کد تفصیلی') + '</form>');
}

function catalogPanel() {
  const count = state.accountCount;
  return section('کدینگ زریال', '<div class="panel-body"><p>' +
    (count ? fm(count) + ' حساب فعال در فهرست سپیدار' : 'برای انتخاب حساب، ابتدا فایل کدینگ سپیدار را وارد کنید.') +
    '</p></div>', btn('مشاهده کدینگ', 'catalog', 'secondary compact', 'list'));
}

function centersPanel() {
  const centerRows = state.centers.map(center => '<tr><td><bdi>' + escape(center.code) + '</bdi></td><td>' + escape(center.name) +
    '</td><td>' + (center.active ? btn('غیرفعال‌کردن', 'center-off', 'secondary compact', '', 'data-id="' + center.id +
      '" aria-label="غیرفعال‌کردن ' + escape(center.name) + '"') : 'غیرفعال') + '</td></tr>').join('');
  const assigned = new Set(state.assigned.map(center => center.id));
  const choices = state.centers.filter(center => center.active).map(center =>
    '<label class="center-option"><input type="checkbox" name="center" value="' + center.id + '"' + (assigned.has(center.id) ? ' checked' : '') +
    '><span>' + escape(center.name) + ' <bdi>' + escape(center.code) + '</bdi></span></label>').join('');
  const person = fundMembers().find(member => member.email === state.target);
  const assign = choices && person ? section('مراکز تنخواه «' + escape(person.name) + '»',
    '<div class="panel-body"><form data-form="assign-centers" data-fund="' + escape(state.target) + '">' +
    fundFilter() + '<div class="center-choices">' +
    choices + '</div>' + submitRow('ذخیره تخصیص') + '</form></div>', '',
    'حسابدار هنگام تأیید روکش از این فهرست انتخاب می‌کند. اگر چیزی مشخص نکنید، همه مراکز فعال در دسترس حسابدارند.') : '';
  return section('فهرست مراکز هزینه', centerRows ? table(['کد', 'نام مرکز', 'وضعیت'], centerRows) :
    '<p class="inline-note">هنوز مرکز هزینه‌ای تعریف نشده است.</p>',
    '<div class="actions">' + btn('افزودن مرکز', 'centers', 'secondary compact', 'plus') +
    (state.centers.filter(center => center.active).length > 1 ? btn('غیرفعال‌کردن گروهی', 'centers-off', 'secondary compact') : '') +
    '</div>', 'مرکز هزینه هنگام بررسی روکش تعیین می‌شود.') + assign;
}

function centersForm() {
  showDialog('افزودن مرکز هزینه', '<form data-form="centers"><div class="form-grid">' +
    field('نام مرکز', input('center_name', '', 'maxlength="120" placeholder="دفتر مرکزی"')) +
    field('کد مرکز', input('center_code', '', 'dir="ltr" maxlength="32" placeholder="1003"')) +
    '</div><details class="catalog-import"><summary>ورود چند مرکز</summary>' +
    field('هر خط یک مرکز', '<textarea name="entries" rows="5" maxlength="12000" placeholder="1003 | دفتر مرکزی"></textarea>',
      'کد و نام را با علامت | جدا کنید.') + '</details>' + submitRow('ذخیره مرکز هزینه') + '</form>');
}

async function showCatalog() {
  accounts = await api('catalog?all=1');
  accountsLoaded = true;
  refreshAccountPickers();
  catalogDraft = null;
  showDialog('کدینگ سپیدار زریال', '<div class="actions">' + btn('افزودن حساب', 'catalog-add', 'primary', 'plus') +
    '</div><div class="catalog-controls">' + field('سطح حساب', select('catalogLevel', Object.entries(accountLabels), catalogLevel)) +
    field('جست‌وجوی کد یا عنوان', input('catalogQuery', catalogQuery, 'type="search"')) +
    field('وضعیت حساب', select('catalogView', [['active','فعال'],['archived','حذف‌شده']], catalogView)) +
    '</div><div data-account-rows></div><details class="catalog-import"><summary>ورود فایل سپیدار</summary>' +
    '<form data-form="catalog"><div class="stack">' +
    field('فایل کدینگ یا گردش دفتر سپیدار', '<input type="file" name="catalogFile" accept=".xls,.xml,.csv,.tsv" required>',
      'Excel 97–2003، XML یا CSV. اطلاعات فایل به کدینگ اضافه می‌شود و عنوان حساب‌های فعال را به‌روز می‌کند.') +
    '<p class="sub" data-catalog-preview role="status"></p></div>' + submitRow('ذخیره کدهای پیش‌نمایش') + '</form></details>');
  const form = dialogBody.querySelector('form');
  form.querySelector('button[type=submit]').disabled = true;
  const level = dialogBody.querySelector('[name=catalogLevel]');
  const query = dialogBody.querySelector('[name=catalogQuery]');
  const visibility = dialogBody.querySelector('[name=catalogView]');
  level.addEventListener('change', () => { catalogLevel = level.value; listAccounts(); });
  query.addEventListener('input', () => { catalogQuery = query.value; listAccounts(); });
  visibility.addEventListener('change', () => { catalogView = visibility.value; listAccounts(); });
  listAccounts();
}

// فایل سپیدار یک‌بار خوانده می‌شود و پیش‌نمایش تعداد کدها را نشان می‌دهد؛ تایید فرم آن را ذخیره می‌کند.
async function previewCatalogFile(input) {
  const form = input.closest('form');
  const button = form?.querySelector('button[type=submit]');
  const report = form?.querySelector('[data-catalog-preview]');
  if (!form || !report) return;
  const file = input.files[0];
  if (button) button.disabled = true;
  catalogDraft = null;
  if (!file) { report.textContent = ''; return; }
  report.textContent = 'در حال خواندن کدها…';
  try {
    const parsed = await readCatalog(file);
    if (!form.isConnected || file !== input.files[0]) return;
    catalogDraft = parsed;
    report.textContent = Object.entries(accountLabels).map(([type, title]) =>
      title + ' ' + fm(parsed.filter(row => row.level === type).length)).join(' · ');
    if (button) button.disabled = false;
  } catch (error) {
    if (form.isConnected && file === input.files[0]) report.textContent = error.message;
  }
}

const searchKey = text => String(text).toLowerCase().trim().replace(/ي/g, 'ی').replace(/ك/g, 'ک')
  .replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15));

function listAccounts() {
  const text = searchKey(catalogQuery);
  const titles = new Map(accounts.filter(row => row.level === 'general').map(row => [row.code, row.name]));
  const rows = accounts.filter(row => row.level === catalogLevel && Boolean(row.archived) === (catalogView === 'archived') &&
    (row.code.includes(text) || searchKey(row.name).includes(text)));
  const subsidiary = catalogLevel === 'subsidiary';
  const rowsView = rows.slice(0, 100).map(row => {
    const target = 'data-level="' + escape(row.level) + '" data-id="' + escape(row.code) + '"';
    const actions = row.archived ? btn('بازیابی', 'catalog-restore', 'secondary compact', '', target) :
      btn('ویرایش', 'catalog-edit', 'secondary compact', '', target) + btn('حذف', 'catalog-remove', 'danger compact', '', target);
    return '<tr><td><bdi>' + escape(row.code) + '</bdi></td><td>' + escape(row.name) + '</td>' +
      (subsidiary ? '<td>' + escape(titles.get(row.parent) || row.parent || '—') + '</td>' : '') +
      '<td><div class="actions catalog-row-actions">' + actions + '</div></td></tr>';
  }).join('');
  dialogBody.querySelector('[data-account-rows]').innerHTML = rows.length ?
    table(subsidiary ? ['کد', 'عنوان', 'حساب کل', 'عملیات'] : ['کد', 'عنوان', 'عملیات'], rowsView) +
    (rows.length > 100 ? '<p class="sub">۱۰۰ ردیف اول از ' + fm(rows.length) + ' حساب. برای یافتن حساب، کد یا عنوان را جست‌وجو کنید.</p>' : '') :
    '<p class="inline-note">کدی یافت نشد.</p>';
}

function accountForm(operation, level, id) {
  const row = id ? accounts.find(entry => entry.level === level && entry.code === id) : null;
  if (id && !row) return;
  const prefix = '<form data-form="catalog-account" data-operation="' + operation + '" data-level="' + escape(level) +
    '" data-original="' + escape(row?.code || '') + '">';
  const back = btn('بازگشت', 'catalog', 'secondary');
  if (operation === 'remove' || operation === 'restore') {
    const remove = operation === 'remove';
    const title = remove ? 'حذف حساب' : 'بازیابی حساب';
    showDialog(title, prefix + '<p><bdi>' + escape(row.code) + '</bdi> · ' + escape(row.name) + '</p>' +
      (remove ? '<p class="sub">حساب از فهرست فعال خارج می‌شود و از بخش حذف‌شده قابل بازیابی است.</p>' : '') +
      submitRow(title, back) + '</form>');
    return;
  }
  const choices = accounts.filter(entry => entry.level === 'general' && !entry.archived)
    .map(entry => [entry.code, entry.code + ' · ' + entry.name]);
  if (row?.parent && !choices.some(([code]) => code === row.parent)) choices.push([row.parent, row.parent]);
  const parent = field('حساب کل', select('parent', [['', 'بدون حساب کل'], ...choices], row?.parent || '')
    .replace(' required>', '>'));
  showDialog(operation === 'add' ? 'افزودن حساب' : 'ویرایش حساب', prefix + '<div class="form-grid">' +
    (row ? '<p class="wide sub">سطح حساب ' + accountLabels[level] + '</p>' :
      field('سطح حساب', select('level', Object.entries(accountLabels), level))) +
    field('کد حساب', input('code', row?.code, 'dir="ltr" maxlength="32" required')) +
    field('عنوان حساب', input('name', row?.name, 'maxlength="220" required'), '', true) +
    '<div class="wide" data-parent-field' + (level === 'subsidiary' ? '' : ' hidden') + '>' + parent +
    '</div></div>' + submitRow('ذخیره حساب', back) + '</form>');
  if (!row) {
    const form = dialogBody.querySelector('form');
    form.elements.level.addEventListener('change', () => {
      form.querySelector('[data-parent-field]').hidden = form.elements.level.value !== 'subsidiary';
    });
  }
}

function submitRow(label, others = '') {
  return '<div class="error-slot" role="alert"></div><div class="dialog-foot">' + others + '<button class="btn primary" type="submit">' + label + '</button></div>';
}

function showDialog(title, body) {
  clearEvidencePreviews();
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
  const edit = canEnterExpense() && row.actor === state.user.email && !row.cover_id && row.state !== 'void';
  const docs = evidenceLink(row.payment_file, 'مدرک پرداخت') + row.invoice_files.map((f, i) =>
    evidenceLink(f, row.invoice_files.length === 1 ? 'فاکتور' : 'فاکتور ' + fm(i + 1))).join('');
  showDialog('جزئیات هزینه', '<div class="stack"><div class="cover-meta">' + badge(row.status) + '<b>' + fm(row.amount) +
    ' ریال</b><span>' + 'تاریخ هزینه ' + days(row.date) + '</span><span>ثبت در ' + chron(row.created) + '</span></div><div><h3>' + escape(row.description) + '</h3><p>' + escape(row.category_name) +
    ' · ' + escape(pay[row.method]) + '</p></div>' +
    (row.center_name ? '<p>مرکز هزینه ' + escape(row.center_name) + ' · <bdi>' + escape(row.center_code) + '</bdi></p>' : '') +
    (row.debt_reason ? '<p class="callout alert">' + (row.status === 'flagged' ? 'دلیل خط قرمز ' : 'دلیل ثبت بدهی ') + escape(row.debt_reason) + '</p>' : '') +
    (row.invoice_waiver_limit != null ? '<p class="callout">ثبت فقط با فیش؛ سقف مجاز در زمان ثبت ' + fm(row.invoice_waiver_limit) + ' ریال</p>' : '') +
    '<div class="file-links">' + docs + '</div><div class="actions">' +
    btn('سوابق ثبت و ضمائم', 'expense-history', 'secondary', '', 'data-id="' + row.id + '"') +
    (row.cover_id ? btn('مشاهده روکش', 'show-cover', 'secondary', '', 'data-id="' + row.cover_id + '"') : '') +
    (edit ? btn('ویرایش هزینه', 'edit-expense', 'primary', '', 'data-id="' + row.id + '"') +
      btn('لغو هزینه', 'void', 'danger', '', 'data-id="' + row.id + '"') : '') + '</div></div>');
}

async function showExceptions() {
  const target = state.target;
  const financeView = canFinance();
  const query = financeView ? { all: '1' } : { fund: target };
  const { flagged, withdrawals } = await api('exceptions?' + new URLSearchParams(query));
  if (target !== state.target || financeView !== canFinance()) return;
  exceptionData = withdrawals;
  const fundName = financeView ? 'همه تنخواه‌داران' : state.members.find(person => person.email === target)?.name || target;
  const ownerLabel = entry => financeView ? escape(entry.name) + ' · ' : '';
  const flaggedRows = flagged.map(entry => '<div class="cover-line"><strong>' + escape(entry.description) + '</strong>' +
    '<b class="amount">' + fm(entry.amount) + ' ریال</b><p class="sub">' + ownerLabel(entry) + days(entry.date) + ' · روکش ' + fm(entry.number) +
    '</p><p class="callout alert">' + escape(entry.reason) + '</p>' +
    btn('مدارک روکش', 'show-cover', 'secondary compact', '', 'data-id="' + entry.cover_id + '"') + '</div>').join('');
  const withdrawalRows = withdrawals.map(entry => '<div class="cover-line"><strong>' + escape(entry.description) + '</strong>' +
    '<b class="amount">' + fm(entry.amount) + ' ریال</b><p class="sub">' + ownerLabel(entry) + days(entry.date) +
    '</p><div class="file-links">' + evidenceLink({ key: entry.payment, name: entry.filename }, 'فیش برداشت') + '</div>' +
    (entry.returned_at ? '<p class="sub">برگشت ثبت شد ' + chron(entry.returned_at) + '</p>' :
      '<p class="callout alert">در انتظار وصول از تنخواه‌دار</p>' + (canFinance() ?
        btn('ثبت برگشت وجه به تنخواه', 'withdrawal-return', 'secondary compact', '', 'data-id="' + entry.id + '"') : '')) + '</div>').join('');
  showDialog('خط قرمزها و برداشت‌های شخصی', '<div class="stack"><p class="sub">' + escape(fundName) + '</p>' + newWithdrawal() +
    '<h3>ردیف‌های خط قرمز</h3>' + (flaggedRows || '<p class="sub">ردیفی علامت‌گذاری نشده است.</p>') +
    '<h3>برداشت‌های اعلام‌شده به حساب شخصی</h3>' + (withdrawalRows || '<p class="sub">برداشت شخصی ثبت نشده است.</p>') + '</div>');
}

function withdrawalForm() {
  if (!canDeclare()) return;
  showDialog('اعلام برداشت شخصی', '<form data-form="withdrawal" data-op="' + crypto.randomUUID() + '"><div class="form-grid">' +
    '<p class="callout wide">اگر از کارت تنخواه برای مورد شخصی برداشت شده، مبلغ را به حساب شخصی‌ات اعلام کن تا حسابدار برای وصول پیگیری کند.</p>' +
    field('مبلغ برداشت (ریال)', num('amount')) + field('تاریخ برداشت', dateInput(state.today)) +
    field('شرح برداشت', area('description'), '', true) +
    '<div class="wide">' + evidencePicker('payment', 'فیش برداشت', 'فیش دستگاه یا رسید بانکی', icon) + '</div></div>' +
    submitRow('اعلام به حساب شخصی‌ام') + '</form>');
  connectEvidence(dialogBody.querySelector('form'));
}

function withdrawalReturn(id) {
  const entry = exceptionData?.find(row => row.id === id && !row.returned_at);
  if (!entry || !canFinance()) return;
  showDialog('ثبت برگشت وجه', '<form data-form="withdrawal-return" data-fund="' + escape(entry.custodian) +
    '" data-id="' + id + '"><p class="sub">' + fm(entry.amount) + ' ریال به ماندهٔ تنخواه برمی‌گردد.</p>' +
    submitRow('تأیید برگشت واقعی وجه', btn('بازگشت', 'exceptions', 'secondary')) + '</form>');
}

async function showExpenseHistory(row) {
  if (!row) return;
  const history = await api('expense-revisions/' + row.id);
  showDialog('سوابق هزینه', '<div class="stack"><p>ثبت اولیه در ' + chron(row.created) + '</p>' +
    (history.length ? history.map(v => '<div class="cover-line"><strong>نسخه ' + fm(v.rev) + ' · ' + chron(v.saved_at) +
      '</strong><p class="sub">' + escape(v.snapshot.description) + ' · ' + fm(v.snapshot.amount) + ' ریال</p><div class="file-links">' +
      evidenceLink({ key: v.snapshot.payment }, 'مدرک پرداخت') +
      v.snapshot.invoices.map((key, i) => evidenceLink({ key }, 'فاکتور ' + fm(i + 1))).join('') + '</div></div>').join('') :
      '<p class="sub">نسخه پیشین وجود ندارد.</p>') +
    btn('بازگشت به جزئیات', 'show-expense', 'secondary', '', 'data-id="' + row.id + '"') + '</div>');
}

function expenseForm(row, scope = state) {
  const all = state.categories.filter(c => c.active || c.id === row?.category).map(c => [c.id, c.name]);
  const first = evidencePicker('payment', 'مدرک پرداخت',
    row?.payment_file ? 'مدرک قبلی محفوظ است. فایل جدید آن را جایگزین می‌کند.' : 'فیش، رسید انتقال یا رسید کارتخوان', icon);
  const second = evidencePicker('invoice', 'فاکتور',
    row?.invoice_files.length ? 'افزودن فایل جدید جایگزین فاکتورهای فعلی می‌شود.' : 'فاکتور دست‌نویس، چاپی، پیش‌فاکتور تأییدشده یا PDF', icon);
  const available = scope.summary.charged - scope.summary.spent - scope.summary.personal + (row?.amount || 0);
  showDialog(row ? 'ویرایش هزینه' : 'ثبت هزینه', '<form data-form="expense" data-op="' + crypto.randomUUID() + '" data-existing="' +
    (row?.id || '') + '" data-rev="' + (row?.rev || '') + '" data-payment="' + Number(Boolean(row?.payment_file)) +
    '" data-fund="' + escape(row?.custodian ?? scope.target) + '" data-waiver="' + escape(row?.invoice_waiver_limit ?? '') +
    '" data-invoices="' + Number(Boolean(row?.invoice_files.length)) + '"><div class="expense-balance">مانده قابل مصرف <b>' +
    fm(available) + ' ریال</b></div><div class="form-grid"><div class="wide expense-amount">' +
    field('مبلغ هزینه (ریال)', num('amount', row?.amount)) + '<p data-expense-rule aria-live="polite"></p></div>' +
    '<div class="expense-category-fields">' + (all.length > 12 ?
      field('جست‌وجوی دسته', input('categorySearch', '', 'type="search" placeholder="مثلاً پیک یا پذیرایی"')) : '') +
    field('دسته هزینه', select('category', all, row?.category, 'انتخاب دسته')) + '</div>' +
    field('تاریخ وقوع هزینه', dateInput(row?.date || state.today)) +
    '<div class="wide evidence-grid">' + first + second + '</div><small class="wide evidence-format">تصویر یا PDF، حداکثر ۴ مگابایت برای هر فایل</small>' +
    field('روش پرداخت', select('method', Object.entries(pay), row?.method || 'transfer')) +
    field('بابت چه خریدی بود؟', area('description', row?.description), 'شرح روشن خرید یا پرداخت را بنویسید.', true) + '</div>' + submitRow('ذخیره هزینه') + '</form>');
  const form = dialogBody.querySelector('form');
  connectEvidence(form);
  form.elements.categorySearch?.addEventListener('input', event => {
    const normalized = value => value.trim().toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک');
    const query = normalized(event.target.value);
    const picker = form.elements.category;
    const current = picker.value;
    const filtered = all.filter(([key, name]) => key === current || normalized(name).includes(query));
    picker.innerHTML = select('category', filtered, current, filtered.length ? 'انتخاب دسته' : 'دسته‌ای پیدا نشد')
      .replace(/^<select[^>]*>|<\/select>$/g, '');
  });

  const update = () => {
    const amount = enteredAmount(form.elements.amount.value);
    const { ceiling, receipt_only_limit: only, auto_cover_balance: auto } = state.config;
    let message = 'مدرک پرداخت برای هر هزینه لازم است.';
    if (!canFinance() && !ceiling) message = 'برای شروع، مدیر باید سقف ثبت هزینه را تعیین کند.';
    else if (!canFinance() && amount >= ceiling) message = 'مبلغ باید کمتر از ' + fm(ceiling) + ' ریال باشد.';
    else if (!canFinance() && only) message = amount && amount > only ? 'برای این مبلغ فاکتور لازم است.' :
      'تا ' + fm(only) + ' ریال، فیش پرداخت کافی است.';
    else if (isOwner() && row?.invoice_waiver_limit != null && amount <= row.invoice_waiver_limit) message = 'فیش برای این هزینه کافی است.';
    else if (amount) message = 'مدرک پرداخت و فاکتور را اضافه کنید.';
    if (amount && amount <= available && auto && available - amount < auto && (canFinance() || ceiling && amount < ceiling)) {
      message += ' پس از ثبت، روکش به کارتابل بررسی می‌رود.';
    }
    form.querySelector('[data-expense-rule]').textContent = message;
  };
  form.elements.amount.addEventListener('input', update);
  update();
}

function enteredAmount(value) {
  const normalized = String(value).replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15)).replace(/[٬,\s]/g, '');
  return /^\d+$/.test(normalized) ? Number(normalized) : 0;
}

function showTour(index) {
  tourOpen = true;
  tourIndex = index;
  showDialog('راهنمای تنخواه', tourPage(state.user.role, index, icon, fm));
}

function chargeForm() {
  const recipients = chargeRecipients();
  if (!canFinance() || !recipients.length) return;
  const recipient = recipients.length === 1 ? '<div class="wide"><p>تنخواه‌دار <b>' + escape(recipients[0].name) +
    '</b></p>' + input('fund', recipients[0].email, 'type="hidden"') + '</div>' :
    field('تنخواه‌دار', select('fund', fundOptions(recipients), fundSelections.get('charges'), 'انتخاب تنخواه‌دار'), '', true);
  showDialog('ثبت شارژ تنخواه', '<form data-form="charge" data-op="' + crypto.randomUUID() + '"><div class="form-grid">' +
    recipient + field('مبلغ شارژ (ریال)', num('amount')) + field('تاریخ شمسی', dateInput(state.today)) +
    field('روش پرداخت', select('method', Object.entries(pay), 'transfer')) +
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
      '> ' + escape(r.description) + ' · <b>' + fm(r.amount) + ' ریال</b></label>').join('') + '</div><p class="sub">حداکثر ۲۵ هزینه در هر روکش</p>' +
    submitRow('تحویل به حسابدار') + '</form>');
}

async function showCover(id) {
  const c = await api('cover/' + id);
  const url = '/api/cover/' + c.id;
  const docs = c.snapshot.items.map(r => '<div class="cover-line"><div><strong>' + escape(r.description) + '</strong><b class="amount">' + fm(r.amount) +
    ' ریال</b></div><p class="sub">' + days(r.date) + ' · ' + escape(r.category_name) + '</p><div class="file-links">' +
    evidenceLink(r.proof, 'مدرک پرداخت') + r.invoices.map((f, i) => evidenceLink(f, r.invoices.length === 1 ? 'فاکتور' : 'فاکتور ' + fm(i + 1))).join('') +
    '</div>' + (r.created ? '<p class="sub">ثبت در ' + chron(r.created) + '</p>' : '') +
    (r.center_name ? '<p class="sub">مرکز هزینه ' + escape(r.center_name) + ' · <bdi>' + escape(r.center_code) + '</bdi></p>' : '') +
    (c.decisions[r.seq] ? '<p class="callout alert">' + (c.flagged_total ? 'خط قرمز · ' : 'بدهی شخصی · ') + escape(c.decisions[r.seq]) + '</p>' : '') +
    (r.invoice_waiver_limit != null ? '<p class="sub">ثبت فقط با فیش تا سقف ' + fm(r.invoice_waiver_limit) + ' ریال</p>' : '') +
    '</div>').join('');
  const print = '<a class="btn secondary" href="' + url + '/print" target="_blank" rel="noopener">' + icon('print') + 'روکش چاپی</a>';
  const archives = '<div class="actions">' + print + link('روکش و ضمائم (ZIP)', url + '/bundle', 'secondary', 'download') +
    (canFinance() && c.status === 'submitted' ? btn('برگشت برای اصلاح', 'return', 'danger', '', 'data-id="' + c.id + '"') : '') + '</div>';
  const title = c.status === 'submitted' && c.posting ? 'سند پیشنهادی سپیدار' : 'سند حسابداری سپیدار';
  const output = '<section class="cover-voucher"><div><h3>' + title + '</h3>' +
    (c.voucher_no ? '<p class="sub">سند شماره ' + fm(c.voucher_no) + '</p>' :
      (c.posting ? '<p class="sub">فایل XLS پس از تأیید حسابدار آماده می‌شود.</p>' : '')) + '</div>' +
    sepidarAction(c) + '</section>' + (c.posting ? postingPreview(c.posting) : '');
  showDialog('روکش تنخواه شماره ' + fm(coverNumber(c)), '<div class="stack"><div class="cover-meta">' + badge(c.status) + '<b>' + fm(c.total) +
    ' ریال</b><span>' + escape(c.snapshot.custodian) + '</span><span>' + chron(c.created) + '</span></div>' +
    (c.balance_at_close != null ? '<p class="sub">بستن خودکار در مانده ' + fm(c.balance_at_close) + ' ریال</p>' : '') +
    (c.flagged_total ? '<p class="callout alert">خط قرمز ' + fm(c.flagged_total) + ' ریال · هزینه پذیرفته‌شده ' +
      fm(c.total - c.flagged_total) + ' ریال</p>' : '') +
    (c.debt_total ? '<p class="callout alert">بدهی شخصی تأییدشده ' + fm(c.debt_total) + ' ریال · هزینه پذیرفته‌شده ' +
      fm(c.total - c.debt_total) + ' ریال</p>' : '') +
    (c.reason ? '<p class="callout alert">دلیل برگشت ' + escape(c.reason) + '</p>' : '') + output + archives + docs + '</div>');
}

function postingPreview(posting) {
  const displayAmount = amount => amount ? fm(amount) : '—';
  const entries = posting.lines.map(line => '<tr><td>' + escape(line.description) + '</td><td><bdi>' +
    escape(line.code || '—') + '</bdi></td><td><bdi>' + escape(line.detail || '—') +
    '</bdi></td><td class="amount">' + displayAmount(line.debit) + '</td><td class="amount">' +
    displayAmount(line.credit) + '</td></tr>').join('');
  const balance = posting.lines.reduce((sum, line) => sum + line.debit, 0);
  const issues = posting.issues.length ? '<details class="callout alert"><summary>' +
    'موارد لازم برای تأیید (' + fm(posting.issues.length) + ')</summary><ul>' +
    posting.issues.map(issue => '<li>' + escape(issue) + '</li>').join('') + '</ul></details>' : '';
  return '<div class="posting-preview stack">' + issues + table(['شرح', 'معین', 'تفصیلی', 'بدهکار (ریال)', 'بستانکار (ریال)'], entries) +
    '<p class="sub">جمع هر طرف سند <strong>' + fm(balance) + ' ریال</strong></p></div>';
}

function draftAccountField(label, name, level, value, active, required = true) {
  const saved = active.get(level + ':' + value);
  const help = '<span data-account-title>' + escape(saved?.name ?? (required ? 'کد یا نام حساب را جست‌وجو کنید.' : 'اختیاری')) + '</span>';
  return field(label, input(name, saved?.code ?? '', 'list="voucher-' + level + '" data-draft-account="' + level +
    '" autocomplete="off" maxlength="32"' + (required ? ' required' : '')), help);
}

async function reviewForm(id, action) {
  if (action === 'returned') {
    showDialog('برگشت روکش برای اصلاح', '<form data-form="review" data-id="' + id +
      '" data-decision="returned">' + field('دلیل برگشت به تنخواه‌دار', area('reason')) +
      submitRow('برگشت برای اصلاح', btn('بازگشت به روکش', 'show-cover', 'secondary', '', 'data-id="' + id + '"')) + '</form>');
    return;
  }
  const [cover, catalog] = await Promise.all([api('cover/' + id), api('catalog')]);
  if (!cover.sepidar) { await showCover(id); return; }
  accounts = catalog;
  accountsLoaded = true;
  refreshAccountPickers();
  const active = new Map(catalog.filter(row => !row.archived).map(row => [row.level + ':' + row.code, row]));
  const pickers = ['subsidiary', 'detail'].map(level => '<datalist id="voucher-' + level + '">' +
    catalog.filter(row => row.level === level && !row.archived).map(row =>
      '<option value="' + escape(row.code) + '" label="' + escape(row.name) + '"></option>').join('') + '</datalist>').join('');
  const settings = cover.sepidar;
  const reviewRows = '<fieldset class="wide review-decisions"><legend>بدهکار · هزینه‌های روکش</legend>' +
    cover.snapshot.items.map(row => reviewExpense(row, settings, active)).join('') + '</fieldset>';
  const note = '<p class="wide sub">حساب معین و تفصیلی هر ردیف از دسته‌بندی همان هزینه خودکار انتخاب شده است. فقط برای اصلاح، کد را تغییر دهید.</p>';
  const fund = '<section class="wide cover-voucher-mapping"><div class="draft-credit-heading"><h3>بستانکار · تنخواه</h3>' +
    '<b data-draft-credit>' + fm(cover.total) + ' ریال</b></div><div class="form-grid">' +
    draftAccountField('معین تنخواه', 'review_petty', 'subsidiary', settings.petty_code, active) +
    draftAccountField('تفصیلی صاحب تنخواه', 'review_custodian', 'detail', settings.custodian_code, active) +
    '</div></section>';
  const voucherFields = '<div class="wide form-grid" data-voucher-fields>' +
    field('شماره سند سپیدار', num('number', settings.next_no), 'شماره را با دفتر سپیدار تطبیق دهید.') +
    field('تاریخ شمسی سند', dateInput(state.today)) + fund + '</div>';
  showDialog('پیش‌نویس سند سپیدار', '<form data-form="review" data-id="' + id + '" data-decision="approved">' +
    pickers + '<div class="form-grid">' + note + voucherFields + reviewRows + '</div>' + submitRow('ثبت سند و دریافت فایل سپیدار',
      btn('بازگشت به روکش', 'show-cover', 'secondary', '', 'data-id="' + id + '"')) + '</form>');
  const form = dialogBody.querySelector('form');
  form.addEventListener('input', event => {
    const field = event.target;
    if (!field.dataset.draftAccount) return;
    const selected = active.get(field.dataset.draftAccount + ':' + draftCode(field.value));
    field.setCustomValidity(field.value.trim() && !selected ? 'کد حساب فعال را از پیشنهادها انتخاب کنید.' : '');
    field.closest('label').querySelector('[data-account-title]').textContent =
      selected?.name ?? (field.required ? 'کد یا نام حساب را جست‌وجو کنید.' : 'اختیاری');
  });
  form.addEventListener('change', event => {
    if (event.target.name !== 'flag') return;
    const reason = form.elements['reason-' + event.target.value];
    reason.disabled = !event.target.checked;
    reason.required = event.target.checked;
    reason.closest('label').hidden = !event.target.checked;
    const fields = event.target.closest('[data-expense-review]').querySelector('[data-row-accounts]');
    fields.hidden = event.target.checked;
    for (const picker of fields.querySelectorAll('input,select')) picker.disabled = fields.hidden;
    const flagged = new Set([...form.querySelectorAll('[name=flag]:checked')].map(box => box.value));
    const accepted = cover.snapshot.items.filter(item => !flagged.has(String(item.seq)));
    form.querySelector('[data-voucher-fields]').hidden = !accepted.length;
    for (const input of form.querySelectorAll('[data-voucher-fields] input')) input.disabled = !accepted.length;
    const total = accepted.reduce((sum, item) => sum + item.amount, 0);
    form.querySelector('[data-draft-credit]').textContent = fm(total) + ' ریال';
    form.querySelector('[type=submit]').textContent = accepted.length ? 'ثبت سند و دریافت فایل سپیدار' : 'ثبت خط قرمزها';
    if (event.target.checked) reason.focus();
  });
}

function draftCode(value) {
  return String(value ?? '').trim().replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15));
}

function reviewExpense(row, settings, active) {
  const options = settings.centers.map(center => [center.id, center.name + ' · ' + center.code]);
  const existing = settings.centers.find(center => center.code === row.center_code);
  const mapped = settings.categories.find(category => category.id === row.category);
  const center = options.length > 1 || (row.center_code && options.length) ?
    field('مرکز هزینه', row.center_code && !existing
      ? select('center-' + row.seq, options, '', 'حفظ مرکز قبلی · ' + row.center_name).replace(' required>', '>')
      : select('center-' + row.seq, options, existing?.id, 'انتخاب مرکز هزینه'), '', true) :
    (options.length === 1 || row.center_name ?
      '<p class="sub wide">مرکز هزینه ' + escape(options.length === 1 ? settings.centers[0].name : row.center_name) + '</p>' : '');
  const accountsForRow = draftAccountField('معین هزینه', 'account-' + row.seq, 'subsidiary', mapped?.code, active) +
    draftAccountField('تفصیلی هزینه', 'detail-' + row.seq, 'detail', mapped?.detail, active, false);
  return '<article class="cover-line review-expense" data-expense-review><div class="review-expense-title"><strong>' +
    escape(row.description) + '</strong><b>' + fm(row.amount) + ' ریال</b></div>' +
    '<div class="file-links">' + evidenceLink(row.proof, 'فیش') +
    row.invoices.map((file, i) => evidenceLink(file, 'فاکتور ' + fm(i + 1))).join('') + '</div>' +
    '<div class="form-grid" data-row-accounts>' + accountsForRow + center + '</div><label class="flag-option">' +
    '<input type="checkbox" name="flag" value="' + row.seq + '"> علامت‌گذاری برای پیگیری</label>' +
    field('دلیل مغایرت', input('reason-' + row.seq, '', 'maxlength="250" disabled')).replace('<label ', '<label hidden ') + '</article>';
}

function categoryForm(id) {
  const c = state.categories.find(entry => entry.id === id);
  showDialog(c ? 'ویرایش دسته هزینه' : 'افزودن دسته هزینه', '<form data-form="category" data-id="' + escape(c?.id || '') +
    '"><div class="form-grid">' + field('نام دسته', input('name', c?.name, 'required maxlength="80"'), '', true) +
    field('کد معین سپیدار', accountPicker('code', c?.code, 'subsidiary')) +
    field('کد تفصیلی سپیدار', accountPicker('detail', c?.detail, 'detail')) +
    '<label class="wide"><input name="active" type="checkbox"' + (!c || c.active ? ' checked' : '') +
    '> دسته برای ثبت هزینه فعال باشد</label></div>' + submitRow('ذخیره دسته') + '</form>');
}

async function ensureAccounts() {
  if (accountsLoaded) return;
  accountsLoaded = true;
  try {
    accounts = await api('catalog');
  } catch {
    accounts = [];
    accountsLoaded = false;
  }
}

function detailSettings() {
  if (!accountsLoaded) {
    ensureAccounts().then(() => {
      const route = currentRoute();
      if (accountsLoaded && route.page === 'admin' && route.tab === 'accounts') render();
    });
  }
  const subsidiaries = accounts.filter(account => account.level === 'subsidiary' && !account.archived);
  const subsidiaryRows = subsidiaries.slice(0, 300).map(account => '<tr><td><bdi>' + escape(account.code) + '</bdi></td><td>' + escape(account.name) +
    '</td><td>' + btn('ویرایش', 'catalog-edit', 'secondary compact', '', 'data-level="subsidiary" data-id="' + escape(account.code) +
      '" aria-label="ویرایش ' + escape(account.name) + '"') + btn('حذف', 'catalog-remove', 'danger compact', '', 'data-level="subsidiary" data-id="' +
      escape(account.code) + '" aria-label="حذف ' + escape(account.name) + '"') + '</td></tr>').join('');
  const metain = section('کدهای معین سپیدار', subsidiaryRows ? table(['کد', 'عنوان', ''], subsidiaryRows) :
    '<p class="inline-note">' + (accountsLoaded ? 'کد معینی ثبت نشده است.' : 'در حال بارگیری کدها…') + '</p>',
    btn('افزودن معین', 'catalog-add', 'secondary compact', 'plus', 'data-level="subsidiary"'),
    'معین‌ها همان حساب‌های سپیدارند که در دسته‌های هزینه و سند تنخواه به‌کار می‌روند؛ کد و عنوان رسمی سپیدار را وارد کنید.');
  const details = accounts.filter(account => account.level === 'detail' && !account.archived);
  const rows = details.slice(0, 300).map(account => '<tr><td><bdi>' + escape(account.code) + '</bdi></td><td>' + escape(account.name) + '</td><td>' +
    btn('حذف', 'catalog-remove', 'danger compact', '', 'data-level="detail" data-id="' + escape(account.code) + '"') + '</td></tr>').join('');
  const importPanel = section('ورود کدینگ از سپیدار', '<div class="panel-body"><form data-form="catalog"><div class="stack">' +
    field('فایل کدینگ یا گردش دفتر سپیدار', '<input type="file" name="catalogFile" accept=".xls,.xml,.csv,.tsv" required>',
      'Excel 97–2003، XML یا CSV. کدهای معین و تفصیلی فایل اضافه می‌شوند و عنوان کدهای فعال به‌روز می‌شود.') +
    '<p class="sub" data-catalog-preview role="status"></p></div>' + submitRow('ذخیره کدهای فایل') + '</form></div>', '',
    'کدگذاری از این مرحله در همین برنامه انجام می‌شود: تفصیلی تنخواه‌داران و مراکز هزینه از همین فایل سپیدار خودکار ساخته می‌شوند.');
  return importPanel + metain + section('کدهای تفصیلی', rows ? table(['کد', 'عنوان', ''], rows) :
    '<p class="inline-note">' + (accountsLoaded ? 'کد تفصیلی فعالی ثبت نشده است.' : 'در حال بارگیری کدها…') + '</p>',
    btn('افزودن تفصیلی', 'catalog-add', 'secondary compact', 'plus', 'data-level="detail"'),
    details.length ? fm(details.length) + ' کد تفصیلی فعال؛ تفصیلی تنخواه‌داران و مراکز هزینه خودکار اضافه می‌شوند و بقیه کدها را با دکمه افزودن ثبت کنید. کد حذف‌شده با همان کد دوباره فعال می‌شود.'
      : 'تفصیلی تنخواه‌داران و مراکز هزینه خودکار اضافه می‌شوند؛ کد جدید را با عنوان رسمی سپیدار وارد کنید.');
}

async function memberForm() {
  await ensureAccounts();
  showDialog('افزودن تنخواه‌دار', '<form data-form="member"><div class="form-grid">' +
    field('نام و نام خانوادگی', input('name', '', 'required maxlength="80"')) +
    (isOwner() ? field('نقش', select('role', [['custodian', 'تنخواه‌دار'], ['accountant', 'حسابدار']], 'custodian')) : '') +
    field('نام کاربری', input('username', '', 'dir="ltr" required maxlength="32" pattern="[A-Za-z][A-Za-z0-9._-]{2,31}" placeholder="yousefi"'),
      'با همین نام کاربری وارد می‌شود.') +
    field('رمز عبور', '<input name="password" type="password" dir="ltr" minlength="8" maxlength="64" required autocomplete="new-password">') +
    field('تکرار رمز عبور', '<input name="confirm" type="password" dir="ltr" minlength="8" maxlength="64" required autocomplete="new-password">') +
    field('کد تفصیلی سپیدار', accountPicker('detail', '', 'detail'), 'تفصیلی همین شخص در دفاتر (مثل ۱۰۲۱۲).') +
    field('کد مرکز هزینه', input('center', '', 'dir="ltr" maxlength="32" placeholder="1001"')) +
    field('نام مرکز هزینه', input('center_name', '', 'maxlength="120" placeholder="دفتر مرکزی"')) +
    '</div>' + submitRow('ذخیره تنخواه‌دار') + '</form>');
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
  const { action, id, kind, level } = control.dataset;
  const r = state?.expenses.find(row => row.id === id);
  try {
    switch (action) {
      case 'reload': await load(); break;
      case 'tour': showTour(0); break;
      case 'tour-prev': showTour(tourIndex - 1); break;
      case 'tour-next': showTour(tourIndex + 1); break;
      case 'tour-finish':
        if (state) finishTour(state.user.role);
        tourOpen = false;
        dialog.close();
        break;
      case 'logout':
        await api('auth/logout', {});
        accounts = [];
        accountsLoaded = false;
        await load();
        break;
      case 'admin-edit': await editAdminRecord(id); break;
      case 'admin-delete': adminConfirm(id, 'delete'); break;
      case 'admin-reopen': adminConfirm(id, 'reopen'); break;
      case 'admin-page':
        admin.page = Number(id);
        await refreshAdmin();
        break;
      case 'enrol': {
        const pending = state.requests.find(request => request.email === id) ??
          (admin.section === 'requests' ? admin.items.find(item => item.id === id) : null);
        if (pending) showDialog('تأیید ثبت‌نام', '<form data-form="enrol" data-id="' + escape(pending.email ?? pending.id) +
          '"><p>برای <b>' + escape(pending.name) + '</b> نقش تعیین کنید.</p>' +
          field('نقش کاربر', select('role', [['custodian','تنخواه‌دار'],['accountant','حسابدار']], '', 'انتخاب نقش')) +
          submitRow('تأیید دسترسی') + '</form>');
        break;
      }
      case 'close': dialog.close(); break;
      case 'new-expense': expenseForm(); break;
      case 'new-withdrawal': withdrawalForm(); break;
      case 'exceptions': await showExceptions(); break;
      case 'withdrawal-return': withdrawalReturn(id); break;
      case 'show-expense': showExpense(r); break;
      case 'expense-history': await showExpenseHistory(r); break;
      case 'catalog': await showCatalog(); break;
      case 'catalog-add': accountForm('add', level || catalogLevel); break;
      case 'catalog-edit': accountForm('edit', level, id); break;
      case 'catalog-remove': accountForm('remove', level, id); break;
      case 'catalog-restore': accountForm('restore', level, id); break;
      case 'centers': centersForm(); break;
      case 'centers-off':
        showDialog('غیرفعال‌کردن مراکز هزینه', '<form data-form="centers-off"><div class="stack">' +
          '<p>مراکز انتخاب‌شده از ثبت هزینه‌های جدید حذف می‌شوند و سوابقشان در بایگانی می‌ماند.</p>' +
          state.centers.filter(center => center.active).map(center => '<label class="cover-line"><input type="checkbox" name="center" value="' +
            center.id + '"> ' + escape(center.name) + '</label>').join('') + '</div>' + submitRow('غیرفعال‌کردن مراکز') + '</form>');
        break;
      case 'center-off': {
        const center = state.centers.find(item => item.id === id);
        if (center) showDialog('غیرفعال‌کردن مرکز هزینه', '<form data-form="center-off" data-id="' + id + '">' +
          '<p>مرکز «' + escape(center.name) + '» از انتخاب‌های جدید حذف می‌شود. سوابق هزینه با نام و کد این مرکز در بایگانی می‌مانند.</p>' +
          submitRow('غیرفعال‌کردن مرکز') + '</form>');
        break;
      }
      case 'edit-expense': expenseForm(r); break;
      case 'new-charge': chargeForm(); break;
      case 'new-cover': coverForm(); break;
      case 'show-cover': await showCover(id); break;
      case 'approve': await reviewForm(id, 'approved'); break;
      case 'return': await reviewForm(id, 'returned'); break;
      case 'category': categoryForm(id); break;
      case 'fund-detail': fundDetailForm(id); break;
      case 'member': await memberForm(); break;
      case 'pick-fund':
        for (const scope of ['dashboard', 'expenses', 'charges', 'covers']) fundSelections.set(scope, id);
        await load();
        break;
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
  if (event.target.name === 'catalogFile') { previewCatalogFile(event.target); return; }
  if (event.target.name === 'fundFilter' && canFinance()) {
    fundSelections.set(fundScope(), event.target.value);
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
  form.dataset.submitting = 'true';
  const data = new FormData(form);
  const body = { ...Object.fromEntries(data), fund: form.dataset.fund ?? state.target };
  const messages = {
    withdrawal: 'برداشت شخصی برای پیگیری حسابدار ثبت شد.', 'withdrawal-return': 'برگشت وجه ثبت شد.',
    expense: 'هزینه و مدارک ثبت شد.', charge: 'شارژ ثبت شد و مانده افزایش یافت.', cover: 'روکش و ضمائم به حسابدار تحویل شد.',
    review: form.dataset.decision === 'approved' ? (data.has('number') ? 'بررسی ثبت شد. سند هزینه‌های پذیرفته‌شده آماده است.' : 'خط قرمزها ثبت شدند.') : 'روکش برای اصلاح برگشت خورد.',
    settings: 'تنظیمات ذخیره شد.', category: 'دسته ذخیره شد.', detail: 'کد تفصیلی ذخیره شد.', member: 'تنخواه‌دار با نام کاربری و تفصیلی ثبت شد.',
    enrol: 'دسترسی همکار فعال شد.', void: 'هزینه لغو شد.',
    catalog: 'فهرست کدهای سپیدار به‌روز شد.',
    'catalog-account': { add: 'حساب اضافه شد.', edit: 'حساب به‌روز شد.', remove: 'حساب حذف شد.', restore: 'حساب بازیابی شد.' }[form.dataset.operation], centers: 'مراکز هزینه ذخیره شدند.',
    'assign-centers': 'مراکز مجاز تنخواه‌دار ذخیره شدند.', 'center-off': 'مرکز هزینه غیرفعال شد.', 'centers-off': 'مراکز هزینه غیرفعال شدند.',
  };
  try {
    let result;
    if (name === 'expense') {
      const amount = enteredAmount(data.get('amount'));
      if (!canFinance() && (!state.config.ceiling || amount >= state.config.ceiling)) {
        throw new Error(state.config.ceiling ? 'مبلغ باید کمتر از سقف تعیین‌شده مدیر باشد.' : 'مدیر باید سقف ثبت هزینه را تعیین کند.');
      }
      addEvidence(form, data, {
        paymentSaved: form.dataset.payment === '1', invoicesSaved: form.dataset.invoices === '1',
        invoiceRequired: (canFinance() || !amount || amount > state.config.receipt_only_limit) &&
          !(isOwner() && form.dataset.waiver !== '' && amount <= Number(form.dataset.waiver)),
      });
      data.set('fund', form.dataset.fund ?? state.target);
      data.set('id', form.dataset.op);
      data.set('existing', form.dataset.existing);
      data.set('rev', form.dataset.rev);
      data.set('mode', canFinance() ? 'finance' : 'custodian');
      result = await api(name, data);
    } else if (name === 'withdrawal') {
      addEvidence(form, data, { paymentSaved: false, invoicesSaved: false, invoiceRequired: false });
      data.set('id', form.dataset.op);
      result = await api('withdrawal', data);
    } else if (name === 'admin-record' && form.dataset.section === 'withdrawals' && data.get('payment')?.size) {
      data.set('id', form.dataset.id);
      result = await api('admin/withdrawal-evidence', data);
    } else if (name === 'catalog-account') {
      const { operation, original, level } = form.dataset;
      result = await api('catalog/account', {
        ...body, level: body.level || level, operation, original, code: body.code ?? original,
      });
      if (operation === 'add') { catalogQuery = ''; catalogLevel = body.level; catalogView = 'active'; }
    } else if (name === 'catalog') {
      if (!catalogDraft?.length) throw new Error('ابتدا یک فایل معتبر انتخاب کنید.');
      result = await api('catalog', catalogDraft);
      catalogDraft = null;
      accounts = await api('catalog');
      messages.catalog = 'کدینگ سپیدار به‌روز شد: ' + fm(result.count) + ' کد ذخیره شد' +
        (result.skipped ? ' و ' + fm(result.skipped) + ' ردیف حساب کل برای تعریف توسط مدیر کنار گذاشته شد' : '') + '.';
    } else {
      if (form.dataset.id) body.id = form.dataset.id;
      if (form.dataset.op) body.id = form.dataset.op;
      if (form.dataset.rev) body.rev = form.dataset.rev;
      if (name === 'review') {
        body.action = form.dataset.decision;
        body.flags = Object.fromEntries(data.getAll('flag').map(seq => [seq, data.get('reason-' + seq)]));
        const reviewed = [...form.querySelectorAll('[name=flag]:not(:checked)')].map(box => box.value);
        body.cost_centers = Object.fromEntries(reviewed.filter(seq => data.get('center-' + seq))
          .map(seq => [seq, data.get('center-' + seq)]));
        body.sepidar = {
          remember: false,
          rows: Object.fromEntries(reviewed.map(seq =>
            [seq, { code: draftCode(data.get('account-' + seq)), detail: draftCode(data.get('detail-' + seq)) }])),
          petty_code: draftCode(data.get('review_petty')),
          custodian_code: draftCode(data.get('review_custodian')),
        };
      }
      if (name === 'centers') {
        const bulk = String(data.get('entries')).trim();
        body.entries = bulk ? bulk.split(/\r?\n/).filter(line => line.trim()).map(line => {
          const [code, title, extra] = line.split('|');
          if (!title?.trim() || extra !== undefined) throw new Error('هر خط باید یک کد و نام جداشده با | داشته باشد.');
          return { code, name: title };
        }) : [{ code: data.get('center_code'), name: data.get('center_name') }];
      }
      if (name === 'charge') body.fund = data.get('fund');
      if (name === 'assign-centers') {
        body.fund = form.dataset.fund;
        body.centers = data.getAll('center');
      }
      if (name === 'center-off' || name === 'centers-off') body.active = false;
      if (name === 'centers-off') {
        body.centers = data.getAll('center');
        if (!body.centers.length) throw new Error('حداقل یک مرکز انتخاب کنید.');
      }
      if (name === 'admin-record') {
        body.section = form.dataset.section;
        body.operation = form.dataset.operation;
        body.confirm = data.has('confirm');
        body.active = data.has('active');
      }
      if (name === 'category') body.active = data.has('active');
      if (name === 'cover') body.expenses = data.getAll('expense');
      const paths = { 'admin-record': 'admin/records', 'withdrawal-return': 'withdrawal/return', 'assign-centers': 'centers/assign', 'center-off': 'centers', 'centers-off': 'centers' };
      result = name === 'enrol' ? await api('member/approve', { email: form.dataset.id, role: body.role }) : await api(paths[name] ?? name, body);
    }
    if (result?.xls_url) {
      const download = document.createElement('a');
      download.href = result.xls_url;
      download.download = '';
      document.body.append(download);
      download.click();
      download.remove();
    }
    if (form.closest('dialog') && dialog.open) dialog.close();
    const closed = result?.closed ?? [];
    const adminMessage = { edited: 'تغییرات ثبت شد.', deleted: 'مورد حذف شد.', disabled: 'مورد غیرفعال شد و سابقه آن حفظ شد.' }[result?.outcome];
    notify(closed.length === 1 ? 'روکش شماره ' + fm(closed[0].number) + ' برای حسابدار آماده شد.' :
      closed.length > 1 ? fm(closed.length) + ' روکش برای حسابدار آماده شد.' : adminMessage ?? messages[name]);
    if (name === 'cover' || closed.length) location.hash = 'covers';
    await load();
    if (closed.length === 1) await showCover(closed[0].id);
    else if (name === 'withdrawal' || name === 'withdrawal-return') await showExceptions();
    else if (name === 'catalog' || name === 'catalog-account') { if (isOwner()) await showCatalog(); else render(); }
    else if (name === 'cover' || name === 'review') await showCover(result.id || form.dataset.id);
  } catch (error) {
    if (errorBox.isConnected) errorBox.textContent = error.message;
    else notify(error.message);
  } finally {
    delete form.dataset.submitting;
    button.disabled = false;
  }
});

dialog.addEventListener('close', () => {
  clearEvidencePreviews();
  catalogDraft = null;
  if (tourOpen && state) finishTour(state.user.role);
  tourOpen = false;
});
window.addEventListener('hashchange', () => {
  if (state && requestedFund() !== loadedFund) load();
  else render();
});
load();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
