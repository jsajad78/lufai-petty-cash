/** Accounting operations. All writes are called within the locked, journalled api boundary. */
function requireAfterOpening_(fid, date) {
  var opening = rows_('OpeningBalances').filter(function (r) { return r.custodian === fid; })[0];
  if (opening && date <= opening.date) throw new Error('تاریخ باید بعد از تاریخ برش مانده افتتاحیه باشد؛ ردیف قدیمی را از مسیر ورود دفاتر وارد کنید.');
}
function captureCover_(cover, items, categories, settings, custodian) {
  cover.snapshot = { settings: cloneData_(settings), categories: cloneData_(categories), custodian: publicUser_(custodian), capturedAt: new Date().toISOString() };
  items.forEach(function (e) { put_('CoverItems', { id: cover.id + ':' + e.id, coverId: cover.id, expenseId: e.id, data: clean_(e) }); });
}
function coverView_(cover) {
  var c = cloneData_(clean_(cover));
  if (c.snapshot) c.snapshot.items = rows_('CoverItems').filter(function (r) { return r.coverId === c.id; }).map(function (r) { return r.data; });
  return c;
}
function validateVoucher_(v, custodian) {
  var codes = rows_('Accounts').map(function (a) { return a.code; });
  var details = rows_('Details').map(function (d) { return d.code; });
  if (!v.lines.length) throw new Error('سند بدون قلم قابل تأیید نیست.');
  v.lines.forEach(function (l) {
    if (!/^\d+$/.test(String(l.code)) || codes.indexOf(String(l.code)) < 0) throw new Error('معین سند در کدینگ وجود ندارد: ' + l.code);
    if (l.detail && details.indexOf(String(l.detail)) < 0 && l.detail !== custodian.detailCode) throw new Error('تفصیلی سند در کدینگ وجود ندارد: ' + l.detail);
    if (!Number.isSafeInteger(l.debit) || !Number.isSafeInteger(l.credit) || l.debit < 0 || l.credit < 0 || (l.debit > 0) === (l.credit > 0)) throw new Error('مبلغ قلم سند معتبر نیست.');
  });
}
function deleteExpense_(u, p) {
  need_(u, 'expense');
  var e = rows_('Expenses').filter(function (r) { return r.id === p.id; })[0];
  if (!e) throw new Error('هزینه پیدا نشد.');
  fundOf_(u, e.custodian); assertVersion_(e, p.expectedUpdated);
  if (['needs_docs', 'ready', 'returned'].indexOf(e.status) < 0) throw new Error('هزینه ارسال‌شده یا تأییدشده حذف نمی‌شود؛ ابتدا روکش باید برگشت داده شود.');
  var reason = String(p.reason || '').trim().slice(0, 300);
  if (!reason) throw new Error('دلیل حذف را بنویسید.');
  put_('Trash', { id: e.id, custodian: e.custodian, data: clean_(e), reason: reason, by: u.username, created: new Date().toISOString(), restored: false });
  remove_('Expenses', 'id', e.id);
  audit_(u, 'حذف ردیف با قابلیت بازیابی', e.id + ': ' + reason);
  return { id: e.id, deleted: true, restorable: true };
}
function restoreExpense_(u, p) {
  need_(u, 'expense');
  var t = rows_('Trash').filter(function (r) { return r.id === p.id && !r.restored; })[0];
  if (!t) throw new Error('هزینه حذف‌شده پیدا نشد.');
  fundOf_(u, t.custodian);
  if (rows_('Expenses').some(function (r) { return r.id === t.id; })) throw new Error('ردیف قبلاً بازیابی شده است.');
  var e = cloneData_(t.data), check = checkExpense(e, ruleCtx_(t.custodian, null));
  if (check.blocks.length) throw new Error(check.blocks[0]);
  requireAfterOpening_(t.custodian, e.date);
  e.status = check.status; e.warns = check.warns; e.coverId = ''; e.updated = nextVersion_(e);
  e.history = (e.history || []).concat([stamp_(u, 'بازیابی هزینه حذف‌شده')]);
  put_('Expenses', e); t.restored = true; put_('Trash', clean_(t));
  return e;
}
function saveOpening_(u, p) {
  need_(u, 'charge');
  var fid = fundOf_(u, p.fund), date = parseJ(p.date), amount = p.amount, source = p.source || {};
  if (!date || date > todayJ() || !Number.isSafeInteger(amount)) throw new Error('تاریخ یا مبلغ مانده افتتاحیه معتبر نیست.');
  if (p.confirm !== true || !String(source.note || '').trim()) throw new Error('تأیید حسابدار و شرح مبنای مانده افتتاحیه لازم است.');
  if (rows_('OpeningBalances').some(function (r) { return r.custodian === fid; })) throw new Error('مانده افتتاحیه قبلاً ثبت شده؛ اصلاح آن باید با مغایرت‌گیری مدیر انجام شود.');
  var f = fundRows_(fid);
  if (f.charges.concat(f.expenses, f.settlements).some(function (r) { return r.date <= date; })) throw new Error('گردش عملیاتی در تاریخ برش یا قبل از آن وجود دارد؛ مانده افتتاحیه موجب دوباره‌شماری می‌شود.');
  if (p.batchId && !rows_('ImportBatches').some(function (b) { return b.id === p.batchId; })) throw new Error('منبع ورود دفاتر پیدا نشد.');
  var opening = { id: 'o' + randomToken_(12), custodian: fid, date: date, amount: amount,
    source: { note: String(source.note).slice(0, 500), reference: String(source.reference || '').slice(0, 200) }, batchId: p.batchId || '', created: new Date().toISOString(), by: u.username };
  put_('OpeningBalances', opening);
  return opening;
}
function recordSettlement_(u, p) {
  need_(u, 'charge');
  var fid = fundOf_(u, p.fund), date = parseJ(p.date), amount = p.amount;
  if (!date || date > todayJ() || !Number.isSafeInteger(amount) || amount <= 0) throw new Error('تاریخ یا مبلغ تسویه معتبر نیست.');
  requireAfterOpening_(fid, date);
  var f = fundRows_(fid), b = fundBalance(f.charges, f.expenses, f.opening, f.settlements), limit;
  if (p.kind === 'cash_return') limit = b.balance;
  else if (p.kind === 'personal_reimbursement') limit = b.personalBalance;
  else if (p.kind === 'rejected_recovery') limit = b.rejectedDebt;
  else throw new Error('نوع تسویه معتبر نیست.');
  if (amount > limit) throw new Error('مبلغ تسویه از مانده قابل تسویه بیشتر است.');
  if (!String(p.reference || '').trim()) throw new Error('شناسه یا شرح رسید تسویه لازم است.');
  var s = { id: 's' + randomToken_(12), custodian: fid, date: date, amount: amount, kind: p.kind,
    reference: String(p.reference).slice(0, 120), note: String(p.note || '').slice(0, 300), by: u.username, created: new Date().toISOString() };
  put_('Settlements', s); return s;
}
function ledger_(u, p) {
  var fid = fundOf_(u, p.fund), f = fundRows_(fid);
  return buildFundLedger({ charges: f.charges, expenses: f.expenses, opening: f.opening, settlements: f.settlements, from: p.from || '', to: p.to || '' });
}
function auditLog_(u) { need_(u, 'settings'); return rows_('Audit').slice(-200).map(clean_); }
function markPosted_(u, p) {
  need_(u, 'review');
  var c = rows_('Covers').filter(function (r) { return r.id === p.id; })[0];
  if (!c || c.status !== 'approved' || !c.voucher || !c.voucher.no) throw new Error('سند تأییدشده با شماره لازم است.');
  if (p.confirm !== true) throw new Error('ثبت واقعی سند در سپیدار را ابتدا تأیید کنید.');
  if (c.posted) return clean_(c);
  c.posted = true; c.postedAt = new Date().toISOString(); c.postedBy = u.username;
  c.history = (c.history || []).concat([stamp_(u, 'اعلام ثبت در سپیدار: ' + c.voucher.no)]);
  put_('Covers', clean_(c)); return clean_(c);
}
function importInput_(u, p) {
  need_(u, 'settings');
  if (!Array.isArray(p.rows) || p.rows.length > 2001) throw new Error('هر مرحله حداکثر ۲۰۰۰ ردیف دفتر؛ ابتدا معین تنخواه را در پیش‌نمایش فیلتر کنید.');
  var detailMap = {}, source = p.source || {};
  rows_('Users').filter(function (m) { return m.role === 'custodian' && m.detailCode; }).forEach(function (m) {
    if (detailMap[m.detailCode]) throw new Error('تفصیلی تنخواه‌دار تکراری است: ' + m.detailCode);
    detailMap[m.detailCode] = m.username;
  });
  var existing = rows_('HistoricalLedger').map(function (r) {
    return Object.assign({}, r, { externalKey: r.sourceId || (r.raw && r.raw.externalKey) || '' });
  });
  var input = { rows: p.rows, mapping: p.mapping || {}, source: source, detailMap: detailMap, unit: p.unit || 'rial', existing: existing };
  return prepareHistoricalImport(input);
}
function previewImport_(u, p) {
  var preview = importInput_(u, p);
  preview.alreadyImported = preview.records.length === 0 && preview.controls.duplicateRows > 0 && preview.controls.invalidRows === 0;
  // A file can be imported in explicit account/detail subsets; identity checks
  // prevent duplicate rows even when subsets overlap or a newer export repeats them.
  return preview;
}
function commitImport_(u, p) {
  var preview = previewImport_(u, p);
  if (preview.alreadyImported) throw new Error('این فایل و شیت قبلاً وارد شده است.');
  if (!preview.canCommit) throw new Error('ورود دفاتر دارای خطای مسدودکننده است؛ پیش‌نمایش را اصلاح کنید.');
  if (p.confirm !== true || (preview.requiresReview && p.acceptWarnings !== true)) throw new Error('تأیید پیش‌نمایش و استثناهای ورود لازم است.');
  var batchId = 'b' + randomToken_(16), now = new Date().toISOString();
  var newRows = preview.records;
  newRows.forEach(function (r, i) {
    var row = Object.assign({}, r, { batchId: batchId, sourceId: r.externalKey || '' });
    row.raw = { original: r.raw, sourceFile:r.sourceFile, sourceSheet:r.sourceSheet, sourceHash:r.sourceHash, originalUnit:r.originalUnit, originalDate:r.originalDate, externalKey:r.externalKey, duplicateCandidates:r.duplicateCandidates };
    put_('HistoricalLedger', row);
  });
  var dates = newRows.map(function (r) { return r.date; }).sort();
  var batch = { id: batchId, fileHash: p.source.fileHash, fileName: p.source.fileName, sheet: p.source.sheet, from: dates[0] || '', to: dates[dates.length - 1] || '',
    count: newRows.length, debit: preview.controls.acceptedDebit, credit: preview.controls.acceptedCredit,
    source: { manifest: preview.manifest, controls: preview.controls, exceptions: preview.exceptions }, mapping: p.mapping, created: now, by: u.username };
  if (JSON.stringify(batch.source).length > 40000) batch.source.exceptions = preview.exceptions.slice(0, 50);
  put_('ImportBatches', batch);
  return { id: batchId, count: batch.count, debit: batch.debit, credit: batch.credit, from: batch.from, to: batch.to };
}
