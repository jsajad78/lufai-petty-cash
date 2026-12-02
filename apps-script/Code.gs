/**
 * تنخواه لوفای — سرور Google Apps Script
 * هم صفحهٔ اپ را سرو می‌کند (doGet) و هم API را (google.script.run → api، یا POST → doPost).
 * داده: تب‌های همین Google Sheet. فایل‌ها: پوشهٔ Drive. ایجنت: DeepSeek API (Agent.gs).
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
    'invoices', 'slips', 'warns', 'ai', 'note', 'history', 'created', 'updated', 'paymentSource'],
  Charges: ['id', 'custodian', 'date', 'amount', 'method', 'reference', 'note', 'by', 'created'],
  Covers: ['id', 'no', 'seq', 'custodian', 'from', 'to', 'items', 'total', 'status', 'submittedDate', 'reviewedDate', 'reviewedBy',
    'reason', 'decisions', 'voucher', 'history', 'created', 'snapshot', 'posted', 'postedAt', 'postedBy'],
  Files: ['id', 'name', 'type', 'owner', 'created'],
  Audit: ['at', 'user', 'action', 'detail', 'id'],
  CoverItems: ['id', 'coverId', 'expenseId', 'data'],
  Trash: ['id', 'custodian', 'data', 'reason', 'by', 'created', 'restored'],
  OpeningBalances: ['id', 'custodian', 'date', 'amount', 'source', 'batchId', 'created', 'by'],
  Settlements: ['id', 'custodian', 'date', 'amount', 'kind', 'reference', 'note', 'by', 'created'],
  HistoricalLedger: ['id', 'batchId', 'sourceRow', 'custodian', 'date', 'documentNo', 'accountCode', 'detailCode', 'debit', 'credit', 'description', 'kind', 'sourceId', 'raw'],
  ImportBatches: ['id', 'fileHash', 'fileName', 'sheet', 'from', 'to', 'count', 'debit', 'credit', 'source', 'mapping', 'created', 'by'],
  Requests: ['id', 'user', 'action', 'digest', 'status', 'response', 'created', 'finished'],
  OperationChunks: ['id', 'requestId', 'seq', 'data'],
  ChatLog: ['id', 'user', 'fund', 'text', 'reply', 'provider', 'steps', 'files', 'created'],
};
var JSON_COLS = { invoices: 1, slips: 1, warns: 1, ai: 1, history: 1, items: 1, decisions: 1, voucher: 1, snapshot: 1, data: 1, raw: 1, source: 1, mapping: 1, response: 1, steps: 1, files: 1 };
var BOOL_COLS = { active: 1, exempt: 1, mustChange: 1, posted: 1, restored: 1 };
var NUM_COLS = { amount: 1, total: 1, seq: 1, expires: 1, debit: 1, credit: 1, count: 1, sourceRow: 1 };
var TEXT_COLS = { code: 1, detailCode: 1, detail: 1, date: 1, from: 1, to: 1, reference: 1, invoiceNo: 1, submittedDate: 1, reviewedDate: 1, no: 1, username: 1, custodian: 1 };
var SESSION_HOURS = 12;

function ss_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}
var cache_ = {};
var schemaChecked_ = {};
function sheet_(name) {
  if (!SCHEMA[name]) throw new Error('جدول ناشناخته.');
  var s = ss_().getSheetByName(name);
  if (!s) {
    s = ss_().insertSheet(name);
    s.getRange(1, 1, 1, SCHEMA[name].length).setValues([SCHEMA[name]]);
    s.setFrozenRows(1);
    s.getRange(1, 1, s.getMaxRows(), SCHEMA[name].length).setNumberFormat('@'); // keep codes like 0501 as text
  } else if (!schemaChecked_[name]) {
    // Append-only schema migration: never shift or overwrite existing data columns.
    var headers = s.getRange(1, 1, 1, SCHEMA[name].length).getValues()[0];
    SCHEMA[name].forEach(function (col, i) {
      if (headers[i] && headers[i] !== col) throw new Error('ستون‌بندی ' + name + ' تغییر کرده؛ ابتدا نسخه پشتیبان و تطبیق ستون‌ها لازم است.');
      if (!headers[i]) s.getRange(1, i + 1, 1, 1).setValues([[col]]);
    });
  }
  schemaChecked_[name] = true;
  return s;
}
function decode_(col, v) {
  if (v === '' || v === null || v === undefined) return JSON_COLS[col] ? null : BOOL_COLS[col] ? false : NUM_COLS[col] ? 0 : '';
  if (JSON_COLS[col]) { try { return JSON.parse(v); } catch (e) { return null; } }
  if (BOOL_COLS[col]) return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1';
  if (NUM_COLS[col]) { var n = Number(v); if (!Number.isSafeInteger(n)) throw new Error('عدد نامعتبر در ستون ' + col + '؛ منبع داده را بررسی کنید.'); return n; }
  return String(v).replace(/^'(?==)/, '');
}
function encode_(col, v) {
  if (v === undefined || v === null) return '';
  if (JSON_COLS[col]) return JSON.stringify(v);
  if (BOOL_COLS[col]) return v ? 'TRUE' : 'FALSE';
  if (NUM_COLS[col]) { var n = Number(v); if (!Number.isSafeInteger(n)) throw new Error('عدد غیرصحیح یا خارج از محدوده در ستون ' + col); return String(n); }
  var text = String(v);
  return text.charAt(0) === '=' ? "'" + text : text;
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
function ensureSheetRows_(sheet, lastRow) {
  var maximum = sheet.getMaxRows();
  if (lastRow > maximum) sheet.insertRowsAfter(maximum, Math.max(lastRow - maximum, 200));
}
function put_(name, obj, key) {
  key = key || 'id';
  if (stagedWrites_) return stagePut_(name, obj, key);
  var s = sheet_(name), cols = SCHEMA[name], list = rows_(name);
  var row = cols.map(function (c) { return encode_(c, obj[c]); });
  var hit = list.filter(function (r) { return String(r[key]) === String(obj[key]); })[0];
  if (hit) {
    s.getRange(hit._row, 1, 1, cols.length).setNumberFormat('@').setValues([row]);
    cols.forEach(function (c) { hit[c] = obj[c]; });
  } else {
    // Write as plain text so Sheets never turns 1405/09/10 into a date or 0501 into 501.
    var at = s.getLastRow() + 1;
    ensureSheetRows_(s, at);
    s.getRange(at, 1, 1, cols.length).setNumberFormat('@').setValues([row]);
    var o = { _row: at }; cols.forEach(function (c) { o[c] = obj[c]; }); list.push(o);
  }
  return obj;
}
function remove_(name, key, value) {
  if (stagedWrites_) return stageRemove_(name, key, value);
  var s = sheet_(name), list = rows_(name);
  for (var i = list.length - 1; i >= 0; i--) if (String(list[i][key]) === String(value)) { s.deleteRow(list[i]._row); }
  delete cache_[name];
}
function replaceAll_(name, list) {
  if (stagedWrites_) return stageReplace_(name, list);
  var s = sheet_(name), cols = SCHEMA[name];
  if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, cols.length).clearContent();
  if (list.length) ensureSheetRows_(s, list.length + 1);
  if (list.length) s.getRange(2, 1, list.length, cols.length).setNumberFormat('@').setValues(list.map(function (o) { return cols.map(function (c) { return encode_(c, o[c]); }); }));
  delete cache_[name];
}
function audit_(user, action, detail) {
  put_('Audit', { id: 'a' + randomToken_(16), at: new Date().toISOString(), user: user ? user.username : '-', action: action, detail: String(detail || '').slice(0, 2000) });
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
  // Always pay the full hash cost so unknown usernames are not distinguishable by timing.
  var given = hash_(String(p.password || ''), u && u.salt || 'unknown-user');
  if (!u || !u.active || !u.hash || given !== u.hash) {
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
    opening: rows_('OpeningBalances').filter(function (c) { return c.custodian === fid; }).map(clean_)[0] || null,
    settlements: rows_('Settlements').filter(function (c) { return c.custodian === fid; }).map(clean_),
  };
}
function ruleCtx_(fid, exp) {
  var f = fundRows_(fid), b = fundBalance(f.charges, f.expenses, f.opening, f.settlements);
  var own = exp && exp.id ? f.expenses.filter(function (e) { return e.id === exp.id; })[0] : null;
  var balance = b.balance + (own && own.status !== 'void' && own.paymentSource !== 'personal' ? own.amount : 0);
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
    covers: rows_('Covers').filter(mine).map(coverView_),
    openings: rows_('OpeningBalances').filter(mine).map(clean_), settlements: rows_('Settlements').filter(mine).map(clean_),
    historicalLedger: rows_('HistoricalLedger').filter(mine).map(clean_), importBatches: all ? rows_('ImportBatches').map(clean_) : [],
    trash: rows_('Trash').filter(mine).filter(function (r) { return !r.restored; }).map(function (r) { return { id:r.id, custodian:r.custodian, description:r.data.description, amount:r.data.amount, date:r.data.date, reason:r.reason, created:r.created }; }),
    ai: aiConfig_().configured, aiProvider: 'deepseek', aiModel: aiConfig_().model,
    chatLog: rows_('ChatLog').filter(function(r){return r.user === u.username;}).slice(-20).map(clean_),
    today: todayJ(),
  };
}

// ---------- writes ----------
function fileRefs_(u, list, kind) {
  return (list || []).slice(0, 10).map(function (f) {
    var known = rows_('Files').filter(function (r) { return r.id === f.id; })[0];
    if (!known || !canSeeFile_(u, known.id)) throw new Error('فایل پیوست معتبر نیست یا دسترسی ندارید.');
    return { id: known.id, name: known.name, type: known.type, kind: kind };
  });
}
function saveExpense_(u, p) {
  need_(u, 'expense');
  var s = settings_();
  if (!s.rulesConfirmed) throw new Error('حسابدار هنوز قوانین تنخواه را تأیید نکرده است.');
  var fid = fundOf_(u, p.fund), d = p.draft || {};
  var existing = d.id ? rows_('Expenses').filter(function (e) { return e.id === d.id; })[0] : null;
  if (d.id && !existing) throw new Error('هزینه پیدا نشد؛ برای ثبت جدید شناسه قدیمی ارسال نکنید.');
  if (existing && existing.custodian !== fid) throw new Error('این هزینه متعلق به تنخواه دیگری است.');
  if (existing && ['needs_docs', 'ready', 'returned'].indexOf(existing.status) < 0) throw new Error('این هزینه در روکش است و قابل ویرایش نیست.');
  if (existing) assertVersion_(existing, d.expectedUpdated || d.updated);
  var exp = {
    id: existing ? existing.id : 'e' + randomToken_(11), custodian: fid,
    amount: d.amount, date: parseJ(d.date) || '', description: String(d.description || '').trim().slice(0, 200),
    method: String(d.method || ''), categoryId: String(d.categoryId || ''), vendor: String(d.vendor || '').slice(0, 80), invoiceNo: String(d.invoiceNo || '').slice(0, 40),
    invoices: fileRefs_(u, d.invoices, 'invoice'), slips: fileRefs_(u, d.slips, 'slip'),
    paymentSource: d.paymentSource || (existing && existing.paymentSource) || 'petty_cash',
    ai: d.ai ? { confidence: Number(d.ai.confidence) || 0, source: String(d.ai.source || ''), amountMismatch: Boolean(d.ai.amountMismatch), by: String(d.ai.by || '') } : null,
    note: String(d.note || '').slice(0, 300),
  };
  var r = checkExpense(exp, ruleCtx_(fid, exp));
  if (r.blocks.length) throw new Error(r.blocks[0]);
  requireAfterOpening_(fid, exp.date);
  if (exp.paymentSource !== 'petty_cash' && exp.paymentSource !== 'personal') throw new Error('منبع پرداخت معتبر نیست.');
  exp.status = r.status; exp.warns = r.warns; exp.coverId = '';
  exp.created = existing ? existing.created : new Date().toISOString(); exp.updated = nextVersion_(existing);
  exp.history = (existing && existing.history || []).concat([stamp_(u, existing ? 'ویرایش' : 'ثبت')]);
  put_('Expenses', exp);
  return exp;
}
function voidExpense_(u, p) { return deleteExpense_(u, p); }
function submitCover_(u, p) {
  need_(u, 'cover');
  if (!settings_().rulesConfirmed) throw new Error('ابتدا قوانین باید تأیید شود.');
  var fid = fundOf_(u, p.fund), from = parseJ(p.from), to = parseJ(p.to);
  if (!from || !to || from > to) throw new Error('بازهٔ تاریخ معتبر نیست.');
  var ctx = ruleCtx_(fid, null);
  var items = rows_('Expenses').filter(function (e) {
    return e.custodian === fid && ['ready', 'needs_docs', 'returned'].indexOf(e.status) >= 0 && e.date >= from && e.date <= to;
  });
  var ready = items.filter(function (e) { return checkExpense(clean_(e), ctx).status === 'ready'; });
  if (!ready.length) throw new Error('در این بازه هزینهٔ آماده‌ای نیست.');
  if (ready.length > 100) throw new Error('هر روکش حداکثر ۱۰۰ قلم؛ بازه را کوچک‌تر کنید.');
  var custodian = userBy_(fid), seq = rows_('Covers').filter(function (c) { return c.custodian === fid; }).length + 1;
  var cover = {
    id: 'k' + randomToken_(11), no: (custodian.detailCode || custodian.username) + '-' + seq, seq: seq, custodian: fid, from: from, to: to,
    items: ready.map(function (e) { return e.id; }), total: sumRial(ready.map(function(e){return e.amount;})),
    status: 'submitted', submittedDate: todayJ(), decisions: {}, history: [stamp_(u, 'ارسال روکش')], created: new Date().toISOString(),
  };
  captureCover_(cover, ready.map(clean_), categories_(), settings_(), custodian);
  put_('Covers', cover);
  ready.forEach(function (e) { e.status = 'in_cover'; e.coverId = cover.id; e.updated = nextVersion_(e); put_('Expenses', clean_(e)); });
  cover.skipped = items.length - ready.length;
  return cover;
}
function recordCharge_(u, p) {
  need_(u, 'charge');
  var fid = fundOf_(u, p.fund), amount = p.amount;
  var f = fundRows_(fid), b = fundBalance(f.charges, f.expenses, f.opening, f.settlements);
  var err = checkCharge(amount, b.balance, settings_());
  if (err) throw new Error(err);
  var date = p.date ? parseJ(p.date) : todayJ();
  if (!date || date > todayJ()) throw new Error('تاریخ شارژ معتبر نیست.');
  requireAfterOpening_(fid, date);
  if (p.method && !METHODS[p.method]) throw new Error('روش پرداخت معتبر نیست.');
  var c = { id: 'g' + randomToken_(11), custodian: fid, date: date, amount: amount, method: String(p.method || 'transfer'),
    reference: String(p.reference || '').slice(0, 40), note: String(p.note || '').slice(0, 200), by: u.username, created: new Date().toISOString() };
  put_('Charges', c);
  return c;
}
function decideCover_(u, p) {
  need_(u, 'review');
  if (p.outcome !== 'approve' && p.outcome !== 'return') throw new Error('تصمیم بررسی معتبر نیست.');
  if (!settings_().rulesConfirmed) throw new Error('ابتدا قوانین باید تأیید شود.');
  var cover = rows_('Covers').filter(function (c) { return c.id === p.id; })[0];
  if (!cover || cover.status !== 'submitted') throw new Error('این روکش دیگر در انتظار بررسی نیست.');
  var decisions = {}, raw = p.decisions || {}, cats = categories_();
  cover.items.forEach(function (id) {
    var d = raw[id]; if (!d) return;
    decisions[id] = { status: d.status === 'rejected' ? 'rejected' : 'approved', reason: String(d.reason || '').slice(0, 200),
      categoryId: cats.some(function (c) { return c.id === d.categoryId && c.active !== false; }) ? d.categoryId : '' };
    if (d.accountCode !== undefined) decisions[id].accountCode = String(d.accountCode).trim();
    if (d.detailCode !== undefined) decisions[id].detailCode = String(d.detailCode).trim();
    if (decisions[id].status === 'rejected' && !decisions[id].reason) throw new Error('برای هر قلم ردشده دلیل لازم است.');
  });
  var items = rows_('Expenses').filter(function (e) { return cover.items.indexOf(e.id) >= 0; });
  if (items.length !== cover.items.length || items.some(function(e){return e.status !== 'in_cover' || e.coverId !== cover.id;})) throw new Error('اقلام روکش تغییر کرده است؛ نیازمند بررسی مدیر.');
  if (p.outcome === 'return') {
    var reason = String(p.reason || '').trim(); if (!reason) throw new Error('دلیل برگشت لازم است.');
    cover.status = 'returned'; cover.reason = reason; cover.decisions = decisions; cover.history = cover.history.concat([stamp_(u, 'برگشت: ' + reason)]);
    put_('Covers', clean_(cover));
    items.forEach(function (e) { e.status = 'returned'; e.coverId = ''; e.updated = nextVersion_(e); e.note = (decisions[e.id] && decisions[e.id].reason) || reason; put_('Expenses', clean_(e)); });
    return clean_(cover);
  }
  var custodian = userBy_(cover.custodian), s = settings_();
  cover.decisions = decisions;
  var voucher = buildVoucher(clean_(cover), items.map(clean_), cats, s, custodian);
  if (!voucher.balanced || voucher.problems.length) throw new Error(voucher.problems[0] || 'سند تراز نیست؛ تأیید انجام نشد.');
  var personalOnlyRejection = voucher.lines.length === 0 && voucher.total === 0 && voucher.rejectedPersonal === cover.total &&
    items.length > 0 && items.every(function (e) { return e.paymentSource === 'personal' && decisions[e.id] && decisions[e.id].status === 'rejected'; });
  if (!personalOnlyRejection) validateVoucher_(voucher, custodian);
  items.forEach(function (e) {
    var d = decisions[e.id]; if (d && d.status === 'rejected') return;
    var check = checkExpense(Object.assign({}, clean_(e), { categoryId: d && d.categoryId || e.categoryId }), ruleCtx_(cover.custodian, e));
    if (check.status !== 'ready') throw new Error('مدارک یا قواعد قلم «' + e.description + '» کامل نیست.');
  });
  cover.status = personalOnlyRejection ? 'rejected' : 'approved'; cover.decisions = decisions; cover.reviewedBy = u.username; cover.reviewedDate = todayJ();
  cover.voucher = personalOnlyRejection ? null : { lines: voucher.lines, total: voucher.total, journalTotal: voucher.journalTotal, rejected: voucher.rejected, rejectedPetty: voucher.rejectedPetty, rejectedPersonal: voucher.rejectedPersonal, date: todayJ(), no: '' };
  cover.history = cover.history.concat([stamp_(u, personalOnlyRejection ? 'بستن روکش؛ رد کامل پرداخت شخصی بدون سند مالی' : 'تأیید و تهیه پیش‌نویس سند')]);
  put_('Covers', clean_(cover));
  items.forEach(function (e) {
    var d = decisions[e.id];
    if (d && d.status === 'rejected') { e.status = 'rejected'; e.note = d.reason; e.history = (e.history || []).concat([stamp_(u, 'رد: ' + d.reason)]); }
    else { e.status = 'approved'; if (d && d.categoryId) e.categoryId = d.categoryId; e.history = (e.history || []).concat([stamp_(u, 'تأیید')]); }
    e.updated = nextVersion_(e); put_('Expenses', clean_(e));
  });
  captureCover_(cover, items.map(clean_), cats, s, custodian);
  put_('Covers', clean_(cover));
  return clean_(cover);
}
function setVoucherNo_(u, p) {
  need_(u, 'review');
  var c = rows_('Covers').filter(function (x) { return x.id === p.id; })[0];
  if (!c || c.status !== 'approved') throw new Error('روکش تأییدشده پیدا نشد.');
  if (c.posted) throw new Error('سند ثبت‌شده قفل است.');
  var no = String(p.no || '').replace(/[۰-۹]/g, function(d){return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d);}).trim();
  // Same limits as the xls export: a positive integer that Excel stores exactly. Leading zeros do not make a new number.
  if (!/^\d{1,15}$/.test(no) || Number(no) <= 0) throw new Error('شماره سند سپیدار باید عدد صحیح مثبت (حداکثر ۱۵ رقم) باشد.');
  no = String(Number(no));
  if (rows_('Covers').some(function(x){return x.id !== c.id && x.voucher && x.voucher.no && Number(x.voucher.no) === Number(no) && x.voucher.date.slice(0,4) === c.voucher.date.slice(0,4);})) throw new Error('این شماره سند در همین سال مالی استفاده شده است.');
  c.voucher.no = no;
  c.history = c.history.concat([stamp_(u, 'شماره سند سپیدار ' + c.voucher.no)]);
  put_('Covers', clean_(c));
}
function saveSettings_(u, p) {
  need_(u, 'settings');
  var x = p.settings || {}, cur = settings_();
  var next = {
    company: String(x.company || cur.company).slice(0, 80), ceiling: Number(x.ceiling), noInvoiceLimit: Number(x.noInvoiceLimit),
    maxSingle: Number(x.maxSingle || 0), maxAgeDays: Number(x.maxAgeDays || 60),
    pettyCode: String(x.pettyCode || '').trim(), slipRequired: Boolean(x.slipRequired),
    payableCode: String(x.payableCode === undefined ? cur.payableCode || '' : x.payableCode).trim(),
    receivableCode: String(x.receivableCode === undefined ? cur.receivableCode || '' : x.receivableCode).trim(),
    rulesConfirmed: false,
  };
  if (!Number.isSafeInteger(next.ceiling) || next.ceiling <= 0) throw new Error('سقف تنخواه معتبر نیست.');
  if (!Number.isSafeInteger(next.noInvoiceLimit) || next.noInvoiceLimit < 0 || next.noInvoiceLimit >= next.ceiling) throw new Error('حد بدون فاکتور باید کمتر از سقف باشد.');
  if (!Number.isSafeInteger(next.maxSingle) || next.maxSingle < 0 || !Number.isSafeInteger(next.maxAgeDays) || next.maxAgeDays < 1) throw new Error('محدودیت‌ها معتبر نیست.');
  if (!next.pettyCode) throw new Error('معین تنخواه لازم است.');
  var cats = Array.isArray(p.categories) ? p.categories.slice(0, 80).map(function (c, i) {
    return { id: String(c.id || 'c' + i).replace(/[^\w-]/g, '').slice(0, 30), name: String(c.name || '').slice(0, 80), code: String(c.code || '').trim(),
      detail: String(c.detail || '').trim(), exempt: Boolean(c.exempt), keywords: String(c.keywords || '').slice(0, 300), active: c.active !== false };
  }) : null;
  var codes = rows_('Accounts').map(function (a) { return a.code; });
  if (cats) {
    var ids = {};
    cats.forEach(function (c) { if (!c.id || !c.name || ids[c.id]) throw new Error('نام یا شناسه سرفصل تکراری یا خالی است.'); ids[c.id] = true; });
    categories_().forEach(function (c) {
      if (!ids[c.id] && rows_('Expenses').some(function (e) { return e.categoryId === c.id; })) throw new Error('سرفصل استفاده‌شده حذف نمی‌شود؛ آن را غیرفعال کنید.');
    });
  }
  if (p.confirm) {
    var bad = (cats || categories_()).filter(function (c) { return c.active && (!c.code || (codes.length && codes.indexOf(c.code) < 0)); });
    if (bad.length) throw new Error('کد معین سرفصل «' + bad[0].name + '» معتبر نیست.');
    [next.pettyCode, next.payableCode, next.receivableCode].filter(Boolean).forEach(function(code) { if (codes.indexOf(code) < 0) throw new Error('کد حساب در کدینگ واردشده وجود ندارد: ' + code); });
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
  // Merge keeps historical mappings intact. New codes still require accountant activation.
  list.forEach(function (a) { put_('Accounts', { code: String(a.code), name: String(a.name || '').slice(0, 120) }, 'code'); });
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
  if (!m.active || p.resetPassword) remove_('Sessions', 'username', username);
  audit_(u, created ? 'عضو جدید' : 'ویرایش عضو', username);
  return { user: publicUser_(m), tempPassword: temp };
}
function changePassword_(u, p) {
  if (hash_(String(p.old || ''), u.salt) !== u.hash) throw new Error('رمز فعلی اشتباه است.');
  var n = String(p.new || '');
  if (n.length < 8) throw new Error('رمز جدید باید حداقل ۸ نویسه باشد.');
  if (n === p.old || n.toLowerCase() === u.username) throw new Error('رمز جدید باید متفاوت باشد.');
  setPassword_(u, n, false);
  rows_('Sessions').filter(function(s){return s.username === u.username && s.token !== currentToken_;}).forEach(function(s){remove_('Sessions','token',s.token);});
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
  if (!bytes.length) throw new Error('فایل خالی است.');
  if (bytes.length > 8 * 1024 * 1024) throw new Error('حجم فایل بیش از ۸ مگابایت است.');
  var blob = Utilities.newBlob(bytes, p.type, String(p.name || 'file').slice(0, 80));
  var file = folder_().createFile(blob);
  var rec = { id: file.getId(), name: String(p.name || 'file').slice(0, 80), type: p.type, owner: u.username, created: new Date().toISOString() };
  put_('Files', rec);
  return rec;
}
function canSeeFile_(u, id) {
  var f = rows_('Files').filter(function (r) { return r.id === id; })[0];
  if (!f) return false;
  if (can_(u, 'allFunds')) return true;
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
  cache_ = {}; schemaChecked_ = {}; stagedWrites_ = null; uncertainWrite_ = false; currentToken_ = token;
  payload = payload || {};
  var lock = null;
  try {
    lock = LockService.getScriptLock(); lock.waitLock(20000);
    recoverWrites_();
    if (action === 'login') return { ok: true, data: login_(payload) };
    var u = session_(token);
    if (u.mustChange && action !== 'changePassword' && action !== 'state' && action !== 'logout') throw new Error('ابتدا رمز عبور را تغییر دهید.');
    var writes = { saveExpense: saveExpense_, voidExpense: voidExpense_, submitCover: submitCover_, recordCharge: recordCharge_, decideCover: decideCover_,
      setVoucherNo: setVoucherNo_, saveSettings: saveSettings_, importAccounts: importAccounts_, saveMember: saveMember_, changePassword: changePassword_, upload: upload_,
      deleteExpense: deleteExpense_, restoreExpense: restoreExpense_, saveOpening: saveOpening_, recordSettlement: recordSettlement_,
      commitImport: commitImport_, markPosted: markPosted_, saveConversation: saveConversation_ };
    var reads = { state: state_, getFile: getFile_, agent: agent_, aiHealth: aiHealth_, previewImport: previewImport_, ledger: ledger_, auditLog: auditLog_ };
    if (action === 'logout') { remove_('Sessions', 'token', token); return { ok: true }; }
    var own = Object.prototype.hasOwnProperty;
    if (own.call(writes, action)) {
      var out = runWrite_(u, action, payload, writes[action]);
      return { ok: true, data: out };
    }
    if (own.call(reads, action)) {
      // Do not hold the spreadsheet write lock during an external AI request.
      if (action === 'agent' || action === 'aiHealth') { lock.releaseLock(); lock = null; }
      return { ok: true, data: reads[action](u, payload) };
    }
    throw new Error('عملیات ناشناخته.');
  } catch (e) {
    var msg = String(e && e.message || e);
    // Script faults (bad input shape, service exceptions) are logged, not echoed to the browser.
    if (e && /^(TypeError|ReferenceError|RangeError|SyntaxError|InternalError)$/.test(e.name)) { console.error(action, e && e.stack || msg); msg = 'درخواست قابل پردازش نیست؛ اطلاعات ورودی را بررسی کنید.'; }
    return msg === 'AUTH' ? { ok: false, auth: true, error: 'نشست منقضی شده؛ دوباره وارد شوید.' } : { ok: false, pending: uncertainWrite_, error: uncertainWrite_ ? 'پاسخ ثبت کامل نشد؛ همان درخواست را دوباره بفرستید تا بدون ثبت تکراری بازیابی شود.' : msg };
  } finally { stagedWrites_ = null; if (lock) lock.releaseLock(); }
}
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('تنخواه لوفای')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
// Optional JSON API for a frontend hosted elsewhere: POST text/plain {"action","payload","token"}.
function doPost(e) {
  var req = {}; try { req = JSON.parse(e.postData.contents); } catch (err) { }
  if (!req || typeof req !== 'object' || Array.isArray(req)) req = {};
  return ContentService.createTextOutput(JSON.stringify(api(req.action, req.payload, req.token))).setMimeType(ContentService.MimeType.JSON);
}
