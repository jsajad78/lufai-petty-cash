/**
 * تنخواه لوفای — سرور Google Apps Script
 * هم صفحهٔ اپ را سرو می‌کند (doGet) و هم API را (google.script.run → api، یا POST → doPost).
 * داده: تب‌های همین Google Sheet. فایل‌ها: پوشهٔ Drive. ایجنت: Claude API (Agent.gs).
 * همهٔ مبالغ ریال است. هر قاعدهٔ مالی در Rules.gs (تولیدشده از web/rules.js) اجرا می‌شود.
 */

// ---------- schema ----------
var SCHEMA = {
  Users: ['username', 'name', 'role', 'detailCode', 'active', 'salt', 'hash', 'mustChange', 'created', 'lastLogin'],
  Sessions: ['token', 'username', 'expires'],
  Settings: ['key', 'value'],
  Categories: ['id', 'name', 'code', 'detail', 'exempt', 'keywords', 'active'],
  Accounts: ['code', 'name'],
  Details: ['code', 'name', 'kind'],
  Expenses: ['id', 'custodian', 'date', 'amount', 'description', 'categoryId', 'method', 'status', 'coverId', 'vendor', 'invoiceNo',
    'invoices', 'slips', 'warns', 'ai', 'note', 'history', 'created', 'updated'],
  Charges: ['id', 'custodian', 'date', 'amount', 'method', 'reference', 'note', 'by', 'created'],
  Covers: ['id', 'no', 'seq', 'custodian', 'from', 'to', 'items', 'total', 'status', 'submittedDate', 'reviewedDate', 'reviewedBy',
    'reason', 'decisions', 'voucher', 'history', 'created'],
  Files: ['id', 'name', 'type', 'owner', 'created'],
  Audit: ['at', 'user', 'action', 'detail'],
};
var JSON_COLS = { invoices: 1, slips: 1, warns: 1, ai: 1, history: 1, items: 1, decisions: 1, voucher: 1 };
var BOOL_COLS = { active: 1, exempt: 1, mustChange: 1 };
var NUM_COLS = { amount: 1, total: 1, seq: 1, expires: 1 };
var TEXT_COLS = { code: 1, detailCode: 1, detail: 1, date: 1, from: 1, to: 1, reference: 1, invoiceNo: 1, submittedDate: 1, reviewedDate: 1, no: 1, username: 1, custodian: 1 };
var SESSION_HOURS = 12;

function ss_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}
var cache_ = {};
function sheet_(name) {
  var s = ss_().getSheetByName(name);
  if (!s) {
    s = ss_().insertSheet(name);
    s.getRange(1, 1, 1, SCHEMA[name].length).setValues([SCHEMA[name]]);
    s.setFrozenRows(1);
    s.getRange(1, 1, s.getMaxRows(), SCHEMA[name].length).setNumberFormat('@'); // keep codes like 0501 as text
  }
  return s;
}
function decode_(col, v) {
  if (v === '' || v === null || v === undefined) return JSON_COLS[col] ? null : BOOL_COLS[col] ? false : NUM_COLS[col] ? 0 : '';
  if (JSON_COLS[col]) { try { return JSON.parse(v); } catch (e) { return null; } }
  if (BOOL_COLS[col]) return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1';
  if (NUM_COLS[col]) return Number(v) || 0;
  return String(v);
}
function encode_(col, v) {
  if (v === undefined || v === null) return '';
  if (JSON_COLS[col]) return JSON.stringify(v);
  if (BOOL_COLS[col]) return v ? 'TRUE' : 'FALSE';
  if (NUM_COLS[col]) return String(Math.round(Number(v) || 0));
  return String(v);
}
function rows_(name) {
  if (cache_[name]) return cache_[name];
  var s = sheet_(name), cols = SCHEMA[name], last = s.getLastRow();
  var values = last > 1 ? s.getRange(2, 1, last - 1, cols.length).getValues() : [];
  cache_[name] = values.map(function (r, i) {
    var o = { _row: i + 2 };
    cols.forEach(function (c, j) { o[c] = decode_(c, r[j]); });
    return o;
  });
  return cache_[name];
}
function clean_(o) { var c = {}; for (var k in o) if (k !== '_row') c[k] = o[k]; return c; }
function put_(name, obj, key) {
  key = key || 'id';
  var s = sheet_(name), cols = SCHEMA[name], list = rows_(name);
  var row = cols.map(function (c) { return encode_(c, obj[c]); });
  var hit = list.filter(function (r) { return String(r[key]) === String(obj[key]); })[0];
  if (hit) {
    s.getRange(hit._row, 1, 1, cols.length).setNumberFormat('@').setValues([row]);
    cols.forEach(function (c) { hit[c] = obj[c]; });
  } else {
    // Write as plain text so Sheets never turns 1405/09/10 into a date or 0501 into 501.
    var at = s.getLastRow() + 1;
    s.getRange(at, 1, 1, cols.length).setNumberFormat('@').setValues([row]);
    var o = { _row: at }; cols.forEach(function (c) { o[c] = obj[c]; }); list.push(o);
  }
  return obj;
}
function remove_(name, key, value) {
  var s = sheet_(name), list = rows_(name);
  for (var i = list.length - 1; i >= 0; i--) if (String(list[i][key]) === String(value)) { s.deleteRow(list[i]._row); }
  delete cache_[name];
}
function replaceAll_(name, list) {
  var s = sheet_(name), cols = SCHEMA[name];
  if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, cols.length).clearContent();
  if (list.length) s.getRange(2, 1, list.length, cols.length).setNumberFormat('@').setValues(list.map(function (o) { return cols.map(function (c) { return encode_(c, o[c]); }); }));
  delete cache_[name];
}
function audit_(user, action, detail) {
  sheet_('Audit').appendRow([new Date().toISOString(), user ? user.username : '-', action, String(detail || '').slice(0, 500)]);
}

// ---------- settings ----------
function settings_() {
  var s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  rows_('Settings').forEach(function (r) { try { s[r.key] = JSON.parse(r.value); } catch (e) { s[r.key] = r.value; } });
  s.displayUnit = 'rial';
  return s;
}
function saveSetting_(key, value) { put_('Settings', { key: key, value: JSON.stringify(value) }, 'key'); }
function categories_() { return rows_('Categories').map(clean_); }

// ---------- auth ----------
function hash_(password, salt) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + password, Utilities.Charset.UTF_8);
  var hex = function (b) { return b.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join(''); };
  var h = hex(bytes);
  for (var i = 0; i < 1000; i++) h = hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  return h;
}
function randomToken_(n) { var t = ''; while (t.length < n) t += Utilities.getUuid().replace(/-/g, ''); return t.slice(0, n); }
function randomPassword_() {
  var abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', p = '';
  var u = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  for (var i = 0; i < 10; i++) p += abc.charAt(parseInt(u.substr(i * 2, 2), 16) % abc.length);
  return p;
}
function setPassword_(user, password, mustChange) {
  user.salt = randomToken_(16);
  user.hash = hash_(password, user.salt);
  user.mustChange = Boolean(mustChange);
  put_('Users', user, 'username');
}
function publicUser_(u) { return { username: u.username, name: u.name, role: u.role, detailCode: u.detailCode, active: u.active, mustChange: u.mustChange }; }
function userBy_(username) { return rows_('Users').filter(function (u) { return u.username === String(username || '').trim().toLowerCase(); })[0]; }

function login_(p) {
  var username = String(p.username || '').trim().toLowerCase();
  var cache = CacheService.getScriptCache(), key = 'fail:' + username, fails = Number(cache.get(key) || 0);
  if (fails >= 6) throw new Error('تلاش ناموفق زیاد بود؛ ۱۰ دقیقه دیگر امتحان کنید.');
  var u = userBy_(username);
  if (!u || !u.active || !u.hash || hash_(String(p.password || ''), u.salt) !== u.hash) {
    cache.put(key, String(fails + 1), 600);
    throw new Error('نام کاربری یا رمز عبور اشتباه است.');
  }
  cache.remove(key);
  var now = Date.now();
  rows_('Sessions').filter(function (r) { return r.expires < now; }).reverse().forEach(function (r) { sheet_('Sessions').deleteRow(r._row); });
  delete cache_.Sessions;
  var token = randomToken_(48);
  put_('Sessions', { token: token, username: u.username, expires: Date.now() + SESSION_HOURS * 3600 * 1000 }, 'token');
  u.lastLogin = new Date().toISOString(); put_('Users', u, 'username');
  audit_(u, 'ورود', '');
  return { token: token, user: publicUser_(u) };
}
function session_(token) {
  if (!token) throw new Error('AUTH');
  var s = rows_('Sessions').filter(function (r) { return r.token === token; })[0];
  if (!s || s.expires < Date.now()) throw new Error('AUTH');
  var u = userBy_(s.username);
  if (!u || !u.active) throw new Error('AUTH');
  return u;
}

// ---------- permissions (same matrix as web/core.js) ----------
var PERMS = {
  owner: ['expense', 'cover', 'charge', 'review', 'settings', 'members', 'allFunds'],
  accountant: ['charge', 'review', 'settings', 'allFunds'],
  custodian: ['expense', 'cover'],
};
function can_(u, p) { return (PERMS[u.role] || []).indexOf(p) >= 0; }
function need_(u, p) { if (!can_(u, p)) throw new Error('این کار در دسترسی نقش شما نیست.'); }
function fundOf_(u, fund) {
  if (u.role === 'custodian') { if (fund && fund !== u.username) throw new Error('فقط تنخواه خودتان در دسترس است.'); return u.username; }
  var c = userBy_(fund);
  if (!c || c.role !== 'custodian') throw new Error('تنخواه‌دار پیدا نشد.');
  return c.username;
}
function stamp_(u, action) { return { at: new Date().toISOString(), by: u.username, byName: u.name, role: u.role, action: action }; }

// ---------- reads ----------
function fundRows_(fid) {
  return {
    expenses: rows_('Expenses').filter(function (e) { return e.custodian === fid; }).map(clean_),
    charges: rows_('Charges').filter(function (c) { return c.custodian === fid; }).map(clean_),
  };
}
function ruleCtx_(fid, exp) {
  var f = fundRows_(fid), b = fundBalance(f.charges, f.expenses);
  var own = exp && exp.id ? f.expenses.filter(function (e) { return e.id === exp.id; })[0] : null;
  var balance = b.balance + (own && own.status !== 'rejected' && own.status !== 'void' ? own.amount : 0);
  return { settings: settings_(), categories: categories_(), today: todayJ(), others: f.expenses, balance: balance, diffDays: diffDaysJ };
}
function state_(u) {
  var all = can_(u, 'allFunds');
  var mine = function (r) { return all || r.custodian === u.username; };
  var members = rows_('Users').filter(function (m) { return all || m.username === u.username; }).map(publicUser_);
  return {
    me: publicUser_(u), settings: settings_(), categories: categories_(),
    coa: all ? rows_('Accounts').map(clean_) : [], details: all ? rows_('Details').map(clean_) : [],
    members: members,
    expenses: rows_('Expenses').filter(mine).map(clean_),
    charges: rows_('Charges').filter(mine).map(clean_),
    covers: rows_('Covers').filter(mine).map(clean_),
    ai: Boolean(PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY')),
    today: todayJ(),
  };
}

// ---------- writes ----------
function fileRefs_(list, kind) {
  return (list || []).slice(0, 10).map(function (f) {
    var known = rows_('Files').filter(function (r) { return r.id === f.id; })[0];
    if (!known) throw new Error('فایل پیوست معتبر نیست.');
    return { id: known.id, name: known.name, type: known.type, kind: kind };
  });
}
function saveExpense_(u, p) {
  need_(u, 'expense');
  var s = settings_();
  if (!s.rulesConfirmed) throw new Error('حسابدار هنوز قوانین تنخواه را تأیید نکرده است.');
  var fid = fundOf_(u, p.fund), d = p.draft || {};
  var existing = d.id ? rows_('Expenses').filter(function (e) { return e.id === d.id; })[0] : null;
  if (existing && existing.custodian !== fid) throw new Error('این هزینه متعلق به تنخواه دیگری است.');
  if (existing && ['needs_docs', 'ready', 'returned'].indexOf(existing.status) < 0) throw new Error('این هزینه در روکش است و قابل ویرایش نیست.');
  var exp = {
    id: existing ? existing.id : 'e' + randomToken_(11), custodian: fid,
    amount: Math.round(Number(d.amount) || 0), date: parseJ(d.date) || '', description: String(d.description || '').trim().slice(0, 200),
    method: String(d.method || ''), categoryId: String(d.categoryId || ''), vendor: String(d.vendor || '').slice(0, 80), invoiceNo: String(d.invoiceNo || '').slice(0, 40),
    invoices: fileRefs_(d.invoices, 'invoice'), slips: fileRefs_(d.slips, 'slip'),
    ai: d.ai ? { confidence: Number(d.ai.confidence) || 0, source: String(d.ai.source || ''), amountMismatch: Boolean(d.ai.amountMismatch), by: String(d.ai.by || '') } : null,
    note: String(d.note || '').slice(0, 300),
  };
  var r = checkExpense(exp, ruleCtx_(fid, exp));
  if (r.blocks.length) throw new Error(r.blocks[0]);
  exp.status = r.status; exp.warns = r.warns; exp.coverId = '';
  exp.created = existing ? existing.created : new Date().toISOString(); exp.updated = new Date().toISOString();
  exp.history = (existing && existing.history || []).concat([stamp_(u, existing ? 'ویرایش' : 'ثبت')]);
  put_('Expenses', exp);
  return exp;
}
function voidExpense_(u, p) {
  need_(u, 'expense');
  var e = rows_('Expenses').filter(function (x) { return x.id === p.id; })[0];
  if (!e) throw new Error('هزینه پیدا نشد.');
  fundOf_(u, e.custodian);
  if (['needs_docs', 'ready', 'returned'].indexOf(e.status) < 0) throw new Error('این هزینه قابل لغو نیست.');
  e.status = 'void'; e.history = (e.history || []).concat([stamp_(u, 'لغو')]);
  put_('Expenses', clean_(e));
}
function submitCover_(u, p) {
  need_(u, 'cover');
  var fid = fundOf_(u, p.fund), from = parseJ(p.from), to = parseJ(p.to);
  if (!from || !to || from > to) throw new Error('بازهٔ تاریخ معتبر نیست.');
  var ctx = ruleCtx_(fid, null);
  var items = rows_('Expenses').filter(function (e) {
    return e.custodian === fid && ['ready', 'needs_docs', 'returned'].indexOf(e.status) >= 0 && e.date >= from && e.date <= to;
  });
  var ready = items.filter(function (e) { return checkExpense(clean_(e), ctx).status === 'ready'; });
  if (!ready.length) throw new Error('در این بازه هزینهٔ آماده‌ای نیست.');
  var custodian = userBy_(fid), seq = rows_('Covers').filter(function (c) { return c.custodian === fid; }).length + 1;
  var cover = {
    id: 'k' + randomToken_(11), no: (custodian.detailCode || custodian.username) + '-' + seq, seq: seq, custodian: fid, from: from, to: to,
    items: ready.map(function (e) { return e.id; }), total: ready.reduce(function (s, e) { return s + e.amount; }, 0),
    status: 'submitted', submittedDate: todayJ(), decisions: {}, history: [stamp_(u, 'ارسال روکش')], created: new Date().toISOString(),
  };
  put_('Covers', cover);
  ready.forEach(function (e) { e.status = 'in_cover'; e.coverId = cover.id; put_('Expenses', clean_(e)); });
  cover.skipped = items.length - ready.length;
  return cover;
}
function recordCharge_(u, p) {
  need_(u, 'charge');
  var fid = fundOf_(u, p.fund), amount = Math.round(Number(p.amount) || 0);
  var f = fundRows_(fid), b = fundBalance(f.charges, f.expenses);
  var err = checkCharge(amount, b.balance, settings_());
  if (err) throw new Error(err);
  var c = { id: 'g' + randomToken_(11), custodian: fid, date: parseJ(p.date) || todayJ(), amount: amount, method: String(p.method || 'transfer'),
    reference: String(p.reference || '').slice(0, 40), note: String(p.note || '').slice(0, 200), by: u.username, created: new Date().toISOString() };
  put_('Charges', c);
  return c;
}
function decideCover_(u, p) {
  need_(u, 'review');
  var cover = rows_('Covers').filter(function (c) { return c.id === p.id; })[0];
  if (!cover || cover.status !== 'submitted') throw new Error('این روکش دیگر در انتظار بررسی نیست.');
  var decisions = {}, raw = p.decisions || {}, cats = categories_();
  cover.items.forEach(function (id) {
    var d = raw[id]; if (!d) return;
    decisions[id] = { status: d.status === 'rejected' ? 'rejected' : 'approved', reason: String(d.reason || '').slice(0, 200),
      categoryId: cats.some(function (c) { return c.id === d.categoryId; }) ? d.categoryId : '' };
    if (decisions[id].status === 'rejected' && !decisions[id].reason) throw new Error('برای هر قلم ردشده دلیل لازم است.');
  });
  var items = rows_('Expenses').filter(function (e) { return cover.items.indexOf(e.id) >= 0; });
  if (p.outcome === 'return') {
    var reason = String(p.reason || '').trim(); if (!reason) throw new Error('دلیل برگشت لازم است.');
    cover.status = 'returned'; cover.reason = reason; cover.decisions = decisions; cover.history = cover.history.concat([stamp_(u, 'برگشت: ' + reason)]);
    put_('Covers', clean_(cover));
    items.forEach(function (e) { e.status = 'returned'; e.coverId = ''; e.note = (decisions[e.id] && decisions[e.id].reason) || reason; put_('Expenses', clean_(e)); });
    return clean_(cover);
  }
  var custodian = userBy_(cover.custodian), s = settings_();
  cover.decisions = decisions;
  var voucher = buildVoucher(clean_(cover), items.map(clean_), cats, s, custodian);
  if (!voucher.balanced) throw new Error('سند تراز نیست؛ تأیید انجام نشد.');
  cover.status = 'approved'; cover.decisions = decisions; cover.reviewedBy = u.username; cover.reviewedDate = todayJ();
  cover.voucher = { lines: voucher.lines, total: voucher.total, rejected: voucher.rejected, date: todayJ(), no: '' };
  cover.history = cover.history.concat([stamp_(u, 'تأیید و صدور سند')]);
  put_('Covers', clean_(cover));
  items.forEach(function (e) {
    var d = decisions[e.id];
    if (d && d.status === 'rejected') { e.status = 'rejected'; e.note = d.reason; e.history = (e.history || []).concat([stamp_(u, 'رد: ' + d.reason)]); }
    else { e.status = 'approved'; if (d && d.categoryId) e.categoryId = d.categoryId; e.history = (e.history || []).concat([stamp_(u, 'تأیید')]); }
    put_('Expenses', clean_(e));
  });
  return clean_(cover);
}
function setVoucherNo_(u, p) {
  need_(u, 'review');
  var c = rows_('Covers').filter(function (x) { return x.id === p.id; })[0];
  if (!c || c.status !== 'approved') throw new Error('روکش تأییدشده پیدا نشد.');
  c.voucher.no = String(p.no || '').replace(/[^\d\-\/A-Za-z]/g, '').slice(0, 20);
  c.history = c.history.concat([stamp_(u, 'شماره سند سپیدار ' + c.voucher.no)]);
  put_('Covers', clean_(c));
}
function saveSettings_(u, p) {
  need_(u, 'settings');
  var x = p.settings || {}, cur = settings_();
  var next = {
    company: String(x.company || cur.company).slice(0, 80), ceiling: Math.round(Number(x.ceiling) || 0), noInvoiceLimit: Math.round(Number(x.noInvoiceLimit) || 0),
    maxSingle: Math.round(Number(x.maxSingle) || 0), maxAgeDays: Math.max(1, Math.round(Number(x.maxAgeDays) || 60)),
    pettyCode: String(x.pettyCode || '').trim(), slipRequired: Boolean(x.slipRequired),
  };
  if (!next.ceiling) throw new Error('سقف تنخواه معتبر نیست.');
  if (!next.noInvoiceLimit || next.noInvoiceLimit >= next.ceiling) throw new Error('حد بدون فاکتور باید کمتر از سقف باشد.');
  if (!next.pettyCode) throw new Error('معین تنخواه لازم است.');
  var cats = Array.isArray(p.categories) ? p.categories.slice(0, 80).map(function (c, i) {
    return { id: String(c.id || 'c' + i).replace(/[^\w-]/g, '').slice(0, 30), name: String(c.name || '').slice(0, 80), code: String(c.code || '').trim(),
      detail: String(c.detail || '').trim(), exempt: Boolean(c.exempt), keywords: String(c.keywords || '').slice(0, 300), active: c.active !== false };
  }) : null;
  var codes = rows_('Accounts').map(function (a) { return a.code; });
  if (p.confirm) {
    var bad = (cats || categories_()).filter(function (c) { return c.active && (!c.code || (codes.length && codes.indexOf(c.code) < 0)); });
    if (bad.length) throw new Error('کد معین سرفصل «' + bad[0].name + '» معتبر نیست.');
    next.rulesConfirmed = true; next.rulesBy = u.username; next.rulesDate = todayJ();
  }
  for (var k in next) saveSetting_(k, next[k]);
  if (cats) replaceAll_('Categories', cats);
  audit_(u, 'قوانین', JSON.stringify(next));
}
function importAccounts_(u, p) {
  need_(u, 'settings');
  var list = (p.accounts || []).filter(function (a) { return /^\d{3,}$/.test(String(a.code)); }).slice(0, 5000);
  if (!list.length) throw new Error('کدی در فایل پیدا نشد.');
  replaceAll_('Accounts', list.map(function (a) { return { code: String(a.code), name: String(a.name || '').slice(0, 120) }; }));
  audit_(u, 'ورود کدینگ', list.length + ' معین');
  return list.length;
}
function saveMember_(u, p) {
  need_(u, 'members');
  var username = String(p.username || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9._-]{2,30}$/.test(username)) throw new Error('نام کاربری باید انگلیسی و حداقل ۳ حرف باشد.');
  var m = userBy_(username), created = !m;
  if (!m) m = { username: username, created: new Date().toISOString() };
  if (m.role === 'owner' && p.role !== 'owner') throw new Error('نقش مدیر قابل تغییر نیست.');
  if (p.role === 'owner' && m.role !== 'owner') throw new Error('فقط یک مدیر وجود دارد.');
  m.name = String(p.name || '').trim().slice(0, 60) || username;
  m.role = ['accountant', 'custodian', 'owner'].indexOf(p.role) >= 0 ? p.role : 'custodian';
  m.detailCode = String(p.detailCode || '').trim().slice(0, 20);
  m.active = m.role === 'owner' ? true : p.active !== false;
  var temp = null;
  if (created || p.resetPassword) { temp = randomPassword_(); setPassword_(m, temp, true); } else put_('Users', clean_(m), 'username');
  if (!m.active) remove_('Sessions', 'username', username);
  audit_(u, created ? 'عضو جدید' : 'ویرایش عضو', username);
  return { user: publicUser_(m), tempPassword: temp };
}
function changePassword_(u, p) {
  if (hash_(String(p.old || ''), u.salt) !== u.hash) throw new Error('رمز فعلی اشتباه است.');
  var n = String(p.new || '');
  if (n.length < 8) throw new Error('رمز جدید باید حداقل ۸ نویسه باشد.');
  if (n === p.old || n.toLowerCase() === u.username) throw new Error('رمز جدید باید متفاوت باشد.');
  setPassword_(u, n, false);
  audit_(u, 'تغییر رمز', '');
}

// ---------- files (Drive) ----------
function folder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('DRIVE_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  var f = DriveApp.createFolder('LUFAI Petty Cash — ضمائم');
  props.setProperty('DRIVE_FOLDER_ID', f.getId());
  return f;
}
var FILE_TYPES = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'image/gif': 1, 'application/pdf': 1 };
function upload_(u, p) {
  need_(u, 'expense');
  if (!FILE_TYPES[p.type]) throw new Error('فقط عکس یا PDF مجاز است.');
  var bytes = Utilities.base64Decode(String(p.data || ''));
  if (bytes.length > 8 * 1024 * 1024) throw new Error('حجم فایل بیش از ۸ مگابایت است.');
  var blob = Utilities.newBlob(bytes, p.type, String(p.name || 'file').slice(0, 80));
  var file = folder_().createFile(blob);
  var rec = { id: file.getId(), name: String(p.name || 'file').slice(0, 80), type: p.type, owner: u.username, created: new Date().toISOString() };
  put_('Files', rec);
  return rec;
}
function canSeeFile_(u, id) {
  if (can_(u, 'allFunds')) return true;
  var f = rows_('Files').filter(function (r) { return r.id === id; })[0];
  return Boolean(f && f.owner === u.username) || rows_('Expenses').some(function (e) {
    return e.custodian === u.username && (e.invoices || []).concat(e.slips || []).some(function (x) { return x.id === id; });
  });
}
function getFile_(u, p) {
  if (!rows_('Files').some(function (r) { return r.id === p.id; }) || !canSeeFile_(u, p.id)) throw new Error('دسترسی به این فایل ندارید.');
  var blob = DriveApp.getFileById(p.id).getBlob();
  return { type: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}

// ---------- entry points ----------
function api(action, payload, token) {
  cache_ = {};
  payload = payload || {};
  var lock = null;
  try {
    if (action === 'login') return { ok: true, data: login_(payload) };
    var u = session_(token);
    if (u.mustChange && action !== 'changePassword' && action !== 'state' && action !== 'logout') throw new Error('ابتدا رمز عبور را تغییر دهید.');
    var writes = { saveExpense: saveExpense_, voidExpense: voidExpense_, submitCover: submitCover_, recordCharge: recordCharge_, decideCover: decideCover_,
      setVoucherNo: setVoucherNo_, saveSettings: saveSettings_, importAccounts: importAccounts_, saveMember: saveMember_, changePassword: changePassword_, upload: upload_ };
    var reads = { state: state_, getFile: getFile_, agent: agent_ };
    if (action === 'logout') { remove_('Sessions', 'token', token); return { ok: true }; }
    if (writes[action]) {
      lock = LockService.getScriptLock(); lock.waitLock(20000);
      var out = writes[action](u, payload);
      if (action !== 'upload' && action !== 'changePassword') audit_(u, action, payload.id || payload.fund || '');
      return { ok: true, data: out };
    }
    if (reads[action]) return { ok: true, data: reads[action](u, payload) };
    throw new Error('عملیات ناشناخته.');
  } catch (e) {
    var msg = String(e && e.message || e);
    return msg === 'AUTH' ? { ok: false, auth: true, error: 'نشست منقضی شده؛ دوباره وارد شوید.' } : { ok: false, error: msg };
  } finally { if (lock) lock.releaseLock(); }
}
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('تنخواه لوفای')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
// Optional JSON API for a frontend hosted elsewhere: POST text/plain {"action","payload","token"}.
function doPost(e) {
  var req = {}; try { req = JSON.parse(e.postData.contents); } catch (err) { }
  return ContentService.createTextOutput(JSON.stringify(api(req.action, req.payload, req.token))).setMimeType(ContentService.MimeType.JSON);
}
