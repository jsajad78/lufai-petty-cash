// Shared financial ingestion and reporting. Raw ledger rows are evidence only:
// importing a historical GL never creates spendable cash or a second charge.
import { parseJ, toJalali } from './jalali.js';
import { normalizeDigits, sumRial } from './rules.js';

const ledgerText = value => normalizeDigits(value ?? '').replace(/\u200c/g, ' ').trim();
const ledgerEffective = row => !['void', 'deleted'].includes(row.status);
const HISTORY_KINDS = { movement: 'movement', 'گردش': 'movement', 'عادی': 'movement', opening: 'opening', 'افتتاحیه': 'opening', 'مانده اول دوره': 'opening', closing: 'closing', 'اختتامیه': 'closing', subtotal: 'subtotal', 'جمع': 'subtotal', 'جمع کل': 'subtotal' };

// Parse to exact integer Rial without rounding or evaluating Excel formulas.
export function importRial(value, unit = 'rial', blankAsZero = false) {
  if (!['rial', 'toman'].includes(unit)) throw new Error('واحد ورودی باید ریال یا تومان مشخص باشد.');
  const rawNumber = ledgerText(value).replace(/\s/g, '');
  if (/[٬,]/.test(rawNumber) && !/^\d{1,3}(?:[٬,]\d{3})+(?:[.٫]\d+)?$/.test(rawNumber)) return null;
  const text = rawNumber.replace(/[٬,]/g, '').replace(/٫/g, '.');
  if (!text) return blankAsZero ? 0 : null;
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const [whole, originalFraction = ''] = text.split('.');
  const fraction = originalFraction.replace(/0+$/, '');
  const decimals = unit === 'toman' ? 1 : 0;
  if (fraction.length > decimals) return null;
  const scaled = Number(whole + fraction.padEnd(decimals, '0'));
  return Number.isSafeInteger(scaled) && scaled >= 0 ? scaled : null;
}

export function importLedgerDate(value, calendar = 'jalali') {
  if (calendar === 'jalali') {
    let text = ledgerText(value);
    // Sepidar GL exports append a midnight clock to the Jalali accounting date.
    const stamp = text.match(/^(1[34]\d{2}[/-]\d{1,2}[/-]\d{1,2})\s+(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:\s+(?:ق\.ظ|ب\.ظ|AM|PM))?$/i);
    if (stamp) text = stamp[1];
    if (/^1[34]\d{6}$/.test(text)) text = `${text.slice(0,4)}/${text.slice(4,6)}/${text.slice(6)}`;
    return parseJ(text);
  }
  let y, m, d;
  if (calendar === 'gregorian') {
    const match = ledgerText(value).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if (!match) return null;
    [, y, m, d] = match.map(Number);
  } else if (['excel1900', 'excel1904'].includes(calendar)) {
    const n = Number(value);
    // Serial 60 is Excel's nonexistent 1900-02-29; pre-1900 ledgers unsupported.
    if (!Number.isInteger(n) || n < (calendar === 'excel1900' ? 61 : 0) || n > 100000) return null;
    const date = new Date(Date.UTC(calendar === 'excel1900' ? 1899 : 1904, calendar === 'excel1900' ? 11 : 0, calendar === 'excel1900' ? 30 : 1) + n * 86400000);
    y = date.getUTCFullYear(); m = date.getUTCMonth() + 1; d = date.getUTCDate();
  } else return null;
  const checked = new Date(Date.UTC(y, m - 1, d));
  if (checked.getUTCFullYear() !== y || checked.getUTCMonth() + 1 !== m || checked.getUTCDate() !== d) return null;
  return parseJ(toJalali(new Date(y, m - 1, d, 12)));
}

export function historicalMatchKey(row) {
  // A candidate key is not an identity: two real same-value lines must survive.
  return JSON.stringify([row.date, row.documentNo, row.accountCode, row.detailCode, row.debit, row.credit, ledgerText(row.description)]);
}

// Select the agreed account(s) in the browser before transporting a large GL.
// Every selected row retains its original Excel row number; source file SHA-256
// always belongs to the unchanged whole file, not the selected JSON.
export function selectHistoricalRows(rows, mapping, accountCodes, { headerRow = 1, rowNumbers = null } = {}) {
  if (!Array.isArray(rows) || !Array.isArray(accountCodes) || !accountCodes.length || !Number.isInteger(mapping?.accountCode)) throw new Error('فیلتر حساب‌های دفتر مشخص نیست.');
  if (!Number.isInteger(headerRow) || headerRow < 0 || headerRow > rows.length) throw new Error('سطر عنوان معتبر نیست.');
  const codes = new Set(accountCodes.map(ledgerText));
  const selected = rows.slice(0, headerRow), originals = selected.map((_,i) => rowNumbers?.[i] ?? i + 1);
  let blankRows = 0;
  for (let i = headerRow; i < rows.length; i++) {
    if (!Array.isArray(rows[i]) || rows[i].every(v => ledgerText(v) === '')) { blankRows++; continue; }
    if (codes.has(ledgerText(rows[i][mapping.accountCode]))) { selected.push(rows[i].slice()); originals.push(rowNumbers?.[i] ?? i + 1); }
  }
  return { rows: selected, rowNumbers: originals, selection: { accountCodes: [...codes], sourceDataRows: rows.length - headerRow,
    selectedRows: selected.length - headerRow, blankRows, excludedAccountRows: rows.length - headerRow - blankRows - (selected.length - headerRow) } };
}

// rows: the original sheet as an array of arrays including its header.
// mapping: zero-based indexes; source.headerRow: one-based header row number.
// sourceId may ONLY map a genuinely stable ERP LINE ID, not a document number.
export function prepareHistoricalImport({ rows, mapping, source, detailMap = {}, unit = 'rial', existing = [] }) {
  if (!Array.isArray(rows) || !mapping || !source) throw new Error('داده و نگاشت ورودی مشخص نیست.');
  if (!source.fileHash || !/^[a-fA-F0-9]{64}$/.test(source.fileHash)) throw new Error('هش SHA-256 فایل اصلی لازم است.');
  if (!source.fileName || !source.sheet) throw new Error('نام فایل و شیت مبنا لازم است.');
  if (!['rial', 'toman'].includes(unit)) throw new Error('واحد فایل ورودی مشخص نیست.');
  const headerRow = source.headerRow ?? 1;
  if (!Number.isInteger(headerRow) || headerRow < 0 || headerRow > rows.length) throw new Error('شماره سطر عنوان معتبر نیست.');
  if (rows.length - headerRow > 10000) throw new Error('هر مرحله ورود حداکثر ۱۰۰۰۰ ردیف دارد؛ فایل را با حفظ محدودهٔ منبع تقسیم کنید.');
  for (const field of ['date', 'detailCode', 'debit', 'credit']) {
    if (!Number.isInteger(mapping[field]) || mapping[field] < 0) throw new Error(`ستون ${field} نگاشت نشده است.`);
  }
  if ((!Number.isInteger(mapping.accountCode) || mapping.accountCode < 0) && !source.accountCode) throw new Error('ستون یا حساب معین مشخص نشده است.');
  if (mapping.sourceId !== undefined && (!source.fiscalYear || !source.system)) throw new Error('شناسهٔ سطر باید همراه نام سیستم و سال مالی باشد.');
  const existingIds = new Map(existing.map(r => [r.id, r])), sourceIds = new Map(), candidates = new Map();
  for (const row of existing) {
    if (row.externalKey) sourceIds.set(row.externalKey, row);
    const key = historicalMatchKey(row); candidates.set(key, [...(candidates.get(key) || []), row.id]);
  }
  const records = [], exceptions = [], excluded = [];
  const controls = { inputRows: rows.length - headerRow, blankRows: 0, excludedRows: 0, acceptedRows: 0, invalidRows: 0, duplicateRows: 0,
    parsedDebit: 0, parsedCredit: 0, acceptedDebit: 0, acceptedCredit: 0, openingDebit: 0, openingCredit: 0, movementDebit: 0, movementCredit: 0 };
  const cell = (row, key) => {
    const index = mapping[key];
    if (key === 'sourceId' && Array.isArray(index)) {
      const parts = index.map(i => Number.isInteger(i) && i >= 0 ? ledgerText(row[i]) : '');
      return parts.every(Boolean) ? JSON.stringify(parts) : '';
    }
    return Number.isInteger(index) && index >= 0 ? row[index] ?? '' : '';
  };
  const issue = (sourceRow, code, message, blocking = true) => exceptions.push({ sourceRow, code, message, blocking });
  for (let i = headerRow; i < rows.length; i++) {
    const raw = rows[i];
    const sourceRow = source.rowNumbers?.[i] ?? ((source.rowOffset || 0) + i + 1);
    if (!Number.isInteger(sourceRow) || sourceRow < 1) throw new Error('شماره سطر مبنا معتبر نیست.');
    if (!Array.isArray(raw)) { controls.invalidRows++; issue(sourceRow, 'invalid_row', 'ردیف ورودی آرایه نیست.'); continue; }
    if (raw.every(v => ledgerText(v) === '')) { controls.blankRows++; continue; }
    const description = String(cell(raw, 'description') || '').trim();
    const kindText = ledgerText(cell(raw, 'kind'));
    const doc = ledgerText(cell(raw, 'documentNo'));
    const rawId = ledgerText(cell(raw, 'sourceId'));
    const label = ledgerText(description);
    // Recognize only exact subtotal captions with no document/line identity.
    const inferredSubtotal = !doc && !rawId && ['جمع', 'جمع کل'].includes(label);
    const inferredOpening = (source.openingDescriptions || []).map(ledgerText).includes(label);
    const kind = kindText ? HISTORY_KINDS[kindText] : inferredSubtotal ? 'subtotal' : inferredOpening ? 'opening' : 'movement';
    if (kind === 'subtotal' || kind === 'closing') {
      excluded.push({ sourceRow, kind, reason: 'جمع یا اختتامیه جدا از گردش عملیاتی نگه داشته شد.', raw: raw.slice() }); controls.excludedRows++; continue;
    }
    const debit = importRial(cell(raw, 'debit'), unit, true), credit = importRial(cell(raw, 'credit'), unit, true);
    if (debit !== null) controls.parsedDebit = sumRial([controls.parsedDebit, debit]);
    if (credit !== null) controls.parsedCredit = sumRial([controls.parsedCredit, credit]);
    const date = importLedgerDate(cell(raw, 'date'), source.calendar || 'jalali');
    const accountCode = ledgerText(cell(raw, 'accountCode') || source.accountCode);
    const detailCode = ledgerText(cell(raw, 'detailCode'));
    const mapped = Object.prototype.hasOwnProperty.call(detailMap, detailCode) ? detailMap[detailCode] : null;
    const custodian = typeof mapped === 'string' ? mapped : mapped?.username || '';
    const before = exceptions.length;
    if (mapping.sourceId !== undefined && !rawId) issue(sourceRow, 'source_id', 'شناسهٔ سطر یا بخشی از شناسهٔ ترکیبی خالی است.');
    if (!kind) issue(sourceRow, 'kind', 'نوع ردیف شناخته نشد؛ گردش، افتتاحیه، اختتامیه یا جمع را مشخص کنید.');
    if (!date) issue(sourceRow, 'date', 'تاریخ معتبر نیست یا تقویم فایل درست انتخاب نشده است.');
    if (source.from && date && date < source.from || source.to && date && date > source.to) issue(sourceRow, 'coverage', 'تاریخ ردیف بیرون از بازهٔ اعلام‌شدهٔ فایل است.');
    // Line identities are scoped by fiscal year; a row from another year would be keyed (and later deduped) under the wrong year.
    if (source.fiscalYear && date && date.slice(0, 4) !== ledgerText(source.fiscalYear)) issue(sourceRow, 'fiscal_year', 'تاریخ ردیف در سال مالی اعلام‌شده نیست؛ دفتر هر سال را جدا وارد کنید.');
    if (!/^\d{3,20}$/.test(accountCode)) issue(sourceRow, 'account', 'کد معین خالی یا نامعتبر است.');
    if (!/^\d{1,20}$/.test(detailCode)) issue(sourceRow, 'detail', 'کد تفصیلی خالی یا نامعتبر است.');
    if (!custodian) issue(sourceRow, 'custodian', 'تفصیلی به تنخواه‌دار نگاشت نشده است.');
    if (debit === null || credit === null) issue(sourceRow, 'amount', 'مبلغ منفی، اعشاری نامعتبر یا خارج از محدوده است.');
    else if (debit === 0 && credit === 0 || debit > 0 && credit > 0) issue(sourceRow, 'amount_sides', 'هر سطر باید دقیقاً یک مبلغ بدهکار یا بستانکار مثبت داشته باشد.');
    if (exceptions.slice(before).some(e => e.blocking)) { controls.invalidRows++; continue; }
    const id = `${source.fileHash.toLowerCase()}:${encodeURIComponent(source.sheet)}:${sourceRow}`;
    const externalKey = rawId ? JSON.stringify([source.system, source.fiscalYear, rawId]) : '';
    const record = { id, batchId: source.batchId || '', sourceRow, custodian, date, documentNo: doc, accountCode, detailCode, debit, credit,
      description, kind, externalKey, sourceFile: source.fileName, sourceSheet: source.sheet, sourceHash: source.fileHash.toLowerCase(),
      originalUnit: unit, originalDate: cell(raw, 'date'), raw: raw.slice() };
    if (existingIds.has(id)) {
      controls.duplicateRows++;
      const same = historicalMatchKey(existingIds.get(id)) === historicalMatchKey(record);
      issue(sourceRow, same ? 'duplicate_source_row' : 'changed_source_row', same ? 'این سطر از همین نسخهٔ فایل قبلاً وارد شده؛ دوباره ثبت نمی‌شود.' : 'مقادیر یک سطر از همان نسخهٔ فایل تغییر کرده است؛ مبنا باید بررسی شود.', !same); continue;
    }
    if (externalKey && sourceIds.has(externalKey)) {
      const previous = sourceIds.get(externalKey);
      controls.duplicateRows++;
      issue(sourceRow, historicalMatchKey(previous) === historicalMatchKey(record) ? 'duplicate_external_id' : 'changed_external_id',
        historicalMatchKey(previous) === historicalMatchKey(record) ? 'شناسهٔ پایدار این سطر قبلاً وارد شده؛ نسخهٔ یکسان دوباره ثبت نمی‌شود.' : 'شناسهٔ موجود با مقادیر متفاوت دیده شد؛ نسخهٔ قبلی خودکار جایگزین نمی‌شود.', historicalMatchKey(previous) !== historicalMatchKey(record)); continue;
    }
    const key = historicalMatchKey(record);
    if (candidates.has(key)) {
      record.duplicateCandidates = candidates.get(key).slice();
      issue(sourceRow, 'possible_duplicate', 'سطر هم‌مبلغ با مشخصات مشابه پیدا شد؛ پیش از تأیید بررسی شود. حذف خودکار نشده است.', false);
    }
    if (typeof cell(raw, 'accountCode') === 'number' || typeof cell(raw, 'detailCode') === 'number') issue(sourceRow, 'numeric_identifier', 'کد حساب در منبع عددی است؛ صفرهای ابتدایی احتمالی با کدینگ تطبیق داده شود.', false);
    records.push(record); existingIds.set(id, record); if (externalKey) sourceIds.set(externalKey, record);
    candidates.set(key, [...(candidates.get(key) || []), id]);
    controls.acceptedRows++;
    controls.acceptedDebit = sumRial([controls.acceptedDebit, debit]); controls.acceptedCredit = sumRial([controls.acceptedCredit, credit]);
    if (kind === 'opening') { controls.openingDebit = sumRial([controls.openingDebit, debit]); controls.openingCredit = sumRial([controls.openingCredit, credit]); }
    else { controls.movementDebit = sumRial([controls.movementDebit, debit]); controls.movementCredit = sumRial([controls.movementCredit, credit]); }
  }
  controls.accountedRows = controls.blankRows + controls.excludedRows + controls.acceptedRows + controls.invalidRows + controls.duplicateRows;
  controls.unaccountedRows = controls.inputRows - controls.accountedRows;
  const blocking = exceptions.filter(e => e.blocking);
  return { records, exceptions, excluded, controls,
    manifest: { ...source, headerRow, unit, rows: controls.inputRows, importedAt: null, operation: 'historical_reference_only', version: 1 },
    canCommit: blocking.length === 0 && records.length > 0 && controls.unaccountedRows === 0,
    requiresReview: exceptions.some(e => !e.blocking) };
}

// A subsidiary ledger need not have equal debits and credits. Its closing balance
// is independently reconciled against a supplied control, never forced to zero.
export function reconcileHistoricalLedger(records, { opening = 0, from = '', to = '', custodian = '', accountCode = '', detailCode = '', fiscalYear = '', expectedClosing = null } = {}) {
  const identityScope = records.filter(r => (!custodian || r.custodian === custodian) && (!accountCode || r.accountCode === accountCode) && (!detailCode || r.detailCode === detailCode));
  const years = [...new Set(identityScope.map(r => String(r.date).slice(0, 4)))];
  const year = String(fiscalYear || (from && from.slice(0, 4)) || (to && to.slice(0, 4)) || (years.length === 1 ? years[0] : ''));
  if (identityScope.length && !year) throw new Error('برای جلوگیری از جمع دوبارهٔ افتتاحیه‌ها، سال دفتر را مشخص کنید.');
  if (from && to && from.slice(0, 4) !== to.slice(0, 4)) throw new Error('بازهٔ دفتر تاریخی باید در یک سال باشد؛ هر سال را جدا تطبیق دهید.');
  const scoped = identityScope.filter(r => !year || String(r.date).startsWith(year + '/'));
  const prior = scoped.filter(r => ['opening', 'movement'].includes(r.kind) && from && r.date < from);
  const inside = scoped.filter(r => ['opening', 'movement'].includes(r.kind) && (!from || r.date >= from) && (!to || r.date <= to));
  const openingRows = inside.filter(r => r.kind === 'opening');
  const movementRows = inside.filter(r => r.kind === 'movement');
  const openingBalance = sumRial([opening, ...prior.map(r => sumRial([r.debit, -r.credit])), ...openingRows.map(r => sumRial([r.debit, -r.credit]))]);
  const debit = sumRial(movementRows.map(r => r.debit)), credit = sumRial(movementRows.map(r => r.credit));
  const closing = sumRial([openingBalance, debit, -credit]);
  return { opening: openingBalance, debit, credit, closing, count: movementRows.length,
    openingCount: prior.length + openingRows.length, sourceCount: scoped.length, excludedCount: scoped.length - prior.length - inside.length,
    expectedClosing, difference: expectedClosing === null ? null : sumRial([closing, -expectedClosing]),
    reconciled: expectedClosing === null ? null : closing === expectedClosing,
    from, to, fiscalYear: year, rows: movementRows.slice().sort((a,b) => a.date.localeCompare(b.date) || (a.sourceRow || 0) - (b.sourceRow || 0)) };
}

// Unified operating cash view with deterministic running balance; personal
// spending is shown with cashEffect=0 and its separate payable movement.
export function buildFundLedger({ charges = [], expenses = [], opening = null, settlements = [], from = '', to = '' } = {}) {
  const cutoff = opening?.date || '';
  const cashAfter = row => !cutoff || row.date > cutoff;
  let rows = [];
  if (opening) rows.push({ id: opening.id, date: opening.date, kind: 'opening', description: 'مانده آغاز کار تأییدشده', amount: opening.amount, cashEffect: opening.amount, personalEffect: 0, source: opening.source || '' });
  for (const c of charges.filter(c => ledgerEffective(c) && cashAfter(c))) rows.push({ ...c, kind: 'charge', description: c.note || 'شارژ تنخواه', cashEffect: c.amount, personalEffect: 0 });
  for (const e of expenses.filter(ledgerEffective)) {
    const personal = e.paymentSource === 'personal';
    if (!personal && !cashAfter(e)) continue;
    rows.push({ ...e, kind: personal ? 'personal_expense' : 'expense', cashEffect: personal ? 0 : -e.amount, personalEffect: personal && e.status === 'approved' ? e.amount : 0 });
  }
  for (const s of settlements.filter(ledgerEffective)) {
    const personal = s.kind === 'personal_reimbursement';
    if (!personal && !cashAfter(s)) continue;
    rows.push({ ...s, description: s.note || s.kind, cashEffect: s.kind === 'cash_return' ? -s.amount : s.kind === 'rejected_recovery' ? s.amount : 0, personalEffect: personal ? -s.amount : 0 });
  }
  rows.sort((a,b) => a.date.localeCompare(b.date) || (a.kind === 'opening' ? -1 : b.kind === 'opening' ? 1 : String(a.created || '').localeCompare(String(b.created || ''))) || String(a.id).localeCompare(String(b.id)));
  let balance = 0, personalBalance = 0;
  rows = rows.map(r => { balance = sumRial([balance, r.cashEffect]); personalBalance = sumRial([personalBalance, r.personalEffect]); return { ...r, balance, personalBalance }; });
  const before = rows.filter(r => from && r.date < from);
  const visible = rows.filter(r => (!from || r.date >= from) && (!to || r.date <= to));
  return { rows: visible, from, to, openingBalance: before.at(-1)?.balance ?? 0, openingPersonal: before.at(-1)?.personalBalance ?? 0,
    closingBalance: visible.at(-1)?.balance ?? before.at(-1)?.balance ?? 0,
    closingPersonal: visible.at(-1)?.personalBalance ?? before.at(-1)?.personalBalance ?? 0,
    cashIn: sumRial(visible.filter(r => r.cashEffect > 0).map(r => r.cashEffect)),
    cashOut: sumRial(visible.filter(r => r.cashEffect < 0).map(r => -r.cashEffect)) };
}
