// The legacy 16-column Sepidar profile is preserved from the original project.
// It must be checked against an empty template exported by the target installation.
import { state } from './store.js';
import { toast, memberName } from './core.js';
import { parseJ } from './jalali.js';
import { coverDocumentModel } from './print.js';

export const SEPIDAR_HEADERS = ['نوع قلم', 'سند حسابداري شماره سند', 'سند حسابداري تاريخ', 'سند حسابداري توضيحات كل سند',
  'اقلام سند حسابداري كد معين', 'اقلام سند حسابداري كد تفصيلي', 'اقلام سند حسابداري بدهكار', 'اقلام سند حسابداري بستانكار',
  'اقلام سند حسابداري شرح قلم', 'اقلام سند حسابداري شماره پيگيري', 'اقلام سند حسابداري تاريخ پيگيري', 'IssueEntityName',
  'IssueEntityRef', 'اقلام سند حسابداري ارز', 'اقلام سند حسابداري مبلغ ارز', 'اقلام سند حسابداري نرخ ارز'];
const ENTITY = 'SG.Accounting.VoucherManagement.Common.DsVoucher, SG.Accounting.VoucherManagement.Common, Version=1.0.0.0, Culture=neutral, PublicKeyToken=null';
export const SEPIDAR_PROFILE = Object.freeze({ id: 'legacy-16', headers: SEPIDAR_HEADERS,
  dateFormat: 'YY/MM/DD', sheetName: 'Sheet1', entity: ENTITY, entityRef: '1', headerVerified: true, importVerified: false });
const MAX_EXCEL_INTEGER = 999999999999999;
const text = v => String(v ?? '');
const normal = v => text(v).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, ' ').trim();
const filenamePart = v => text(v).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 100) || 'document';

export function resolveSepidarProfile(profile = {}) {
  const p = { ...SEPIDAR_PROFILE, ...profile };
  if (!Array.isArray(p.headers) || p.headers.length !== 16 || p.headers.some(h => typeof h !== 'string' || !h.trim())) throw new Error('الگوی سپیدار باید ۱۶ ستون معتبر داشته باشد.');
  if (!['YY/MM/DD', 'YYYY/MM/DD'].includes(p.dateFormat)) throw new Error('قالب تاریخ سپیدار مشخص نیست.');
  if (typeof p.sheetName !== 'string' || !p.sheetName || p.sheetName.length > 31 || /[\\/?*\[\]:]/.test(p.sheetName)) throw new Error('نام برگهٔ الگوی سپیدار معتبر نیست.');
  return p;
}

export function sepidarDate(value, format = 'YY/MM/DD') {
  const j = parseJ(normal(value));
  if (!j) throw new Error('تاریخ سند برای خروجی سپیدار معتبر نیست.');
  if (format === 'YYYY/MM/DD') return j;
  if (format !== 'YY/MM/DD') throw new Error('قالب تاریخ سپیدار مشخص نیست.');
  return j.slice(2);
}

// Recalculate every control from the lines; never trust a stored balanced=true flag.
export function voucherExportProblems(cover, { accounts = [], covers = [] } = {}) {
  const problems = [], v = cover?.voucher;
  if (!['approved', 'exported', 'posted'].includes(cover?.status)) problems.push('ابتدا روکش باید تأیید شود.');
  if (!v || !Array.isArray(v.lines) || v.lines.length < 2) return [...problems, 'سند حسابداری کامل نیست.'];
  if (!/^\d+$/.test(normal(v.no)) || !Number.isSafeInteger(Number(normal(v.no))) || Number(normal(v.no)) <= 0 || Number(normal(v.no)) > MAX_EXCEL_INTEGER) problems.push('شمارهٔ سند سپیدار باید عدد صحیح مثبت باشد؛ آن را وارد و ثبت کنید.');
  if (!parseJ(normal(v.date))) problems.push('تاریخ سند معتبر نیست.');
  if (Array.isArray(v.problems)) problems.push(...v.problems.filter(Boolean).map(text));
  let debit = 0, credit = 0;
  for (let i = 0; i < v.lines.length; i++) {
    const l = v.lines[i], d = l.debit ?? 0, c = l.credit ?? 0;
    if (![d, c].every(n => Number.isSafeInteger(n) && n >= 0 && n <= MAX_EXCEL_INTEGER) || (d > 0) === (c > 0)) problems.push(`مبلغ بدهکار/بستانکار سطر ${i + 1} معتبر نیست.`);
    else { debit += d; credit += c; }
    if (!text(l.code).trim()) problems.push(`معین سطر ${i + 1} تعیین نشده است.`);
    else if (accounts.length && !accounts.some(a => text(a.code) === text(l.code))) problems.push(`معین ${text(l.code)} در کدینگ تأییدشده نیست.`);
    if (l.detailRequired && !text(l.detail).trim()) problems.push(`تفصیلی سطر ${i + 1} تعیین نشده است.`);
  }
  if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit) || debit > MAX_EXCEL_INTEGER || credit > MAX_EXCEL_INTEGER || debit !== credit || debit <= 0) problems.push('جمع واقعی سند معتبر و تراز نیست.');
  const year = parseJ(normal(v.date))?.slice(0, 4);
  if (text(v.no).trim() && covers.some(c => c.id !== cover.id && c.voucher && Number(normal(c.voucher.no)) === Number(normal(v.no)) && parseJ(normal(c.voucher.date))?.slice(0, 4) === year && ['approved', 'exported', 'posted'].includes(c.status))) problems.push('این شمارهٔ سند در همین سال برای روکش دیگری استفاده شده است.');
  return [...new Set(problems)];
}

export function voucherRows(cover, profile = SEPIDAR_PROFILE) {
  const p = resolveSepidarProfile(profile), v = cover.voucher;
  if (!v?.lines) throw new Error('سند حسابداری پیدا نشد.');
  const no = Number(normal(v.no));
  if (!/^\d+$/.test(normal(v.no)) || !Number.isSafeInteger(no) || no <= 0 || no > MAX_EXCEL_INTEGER) throw new Error('شمارهٔ سند سپیدار باید عدد صحیح مثبت باشد؛ آن را وارد و ثبت کنید.');
  const custodian = cover.snapshot?.custodian?.name || memberName(cover.custodian);
  const head = `روکش تنخواه ${cover.no} — ${custodian} — ${cover.from} تا ${cover.to}`;
  const date = sepidarDate(v.date, p.dateFormat);
  return v.lines.map(l => ['VoucherItem', no, date, head, text(l.code), text(l.detail), l.debit ?? 0, l.credit ?? 0,
    text(l.desc), text(cover.no), date, text(p.entity), text(p.entityRef), '', '', '']);
}

export function workbookBytes(X, rows, { sheetName = 'Sheet1', bookType = 'biff8', textColumns = [] } = {}) {
  if (!X?.utils || typeof X.write !== 'function') throw new Error('کتابخانهٔ اکسل بارگذاری نشد.');
  if (!Array.isArray(rows) || !rows.length || !rows[0].length) throw new Error('جدول خروجی خالی است.');
  if (bookType === 'biff8' && (rows.length > 65536 || Math.max(...rows.map(r => r.length)) > 256)) throw new Error('تعداد سطر یا ستون از ظرفیت فایل xls بیشتر است.');
  const ws = X.utils.aoa_to_sheet(rows);
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) {
    const cell = ws[X.utils.encode_cell({ r, c })];
    if (!cell) continue;
    // Descriptions beginning with =,+,-,@ remain literal text, never formulas.
    if (typeof rows[r][c] === 'string' || textColumns.includes(c)) { cell.t = 's'; cell.v = text(rows[r][c]); delete cell.f; }
  }
  ws['!cols'] = Array.from({ length: Math.max(...rows.map(r => r.length)) }, () => ({ wch: 20 }));
  const wb = X.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  wb.Props = { Author: 'LUFAI', Subject: 'Petty cash — amounts in IRR' };
  X.utils.book_append_sheet(wb, ws, sheetName);
  return X.write(wb, { bookType, type: 'array', bookSST: true });
}

function downloadBytes(filename, bytes, mime) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function exportVoucher(cover, profile = state.settings.sepidarProfile || SEPIDAR_PROFILE) {
  try {
    const problems = voucherExportProblems(cover, { accounts: state.coa, covers: state.covers });
    if (problems.length) throw new Error(problems.join(' '));
    const p = resolveSepidarProfile(profile);
    const bytes = workbookBytes(globalThis.XLSX, [p.headers, ...voucherRows(cover, p)], { sheetName: p.sheetName, bookType: 'biff8', textColumns: [0, 2, 3, 4, 5, 8, 9, 10, 11, 12] });
    downloadBytes(`sepidar-voucher-${filenamePart(cover.no)}.xls`, bytes, 'application/vnd.ms-excel');
    toast('فایل xls آماده شد؛ پس از ورود در سپیدار، شماره و جمع سند را کنترل کنید.', 'ok');
    return true;
  } catch (e) { toast(e.message || 'دانلود انجام نشد.', 'bad'); return false; }
}

export async function exportCover(cover) {
  try {
    const m = coverDocumentModel(cover, state);
    const rows = [['شرکت', m.company], ['روکش', m.no], ['تنخواه‌دار', m.custodianName], ['تفصیلی', m.detailCode], ['بازه', `${m.from} تا ${m.to}`], ['واحد', 'ریال'], [],
      ['ردیف', 'تاریخ', 'شرح', 'سرفصل', 'کد معین', 'روش پرداخت', 'منبع وجه', 'مبلغ (ریال)', 'فاکتور', 'فیش', 'نتیجه بررسی', 'توضیح']];
    m.items.forEach((e, i) => rows.push([i + 1, e.date, e.description, e.categoryName, e.code, e.methodLabel, e.sourceLabel, e.amount,
      e.invoices?.length || 0, e.slips?.length || 0, e.statusLabel, e.reason]));
    rows.push(['', '', 'جمع اقلام', '', '', '', '', m.total]);
    rows.push(['', '', 'جمع ردشده', '', '', '', '', m.rejected]);
    rows.push(['', '', 'جمع پذیرفته‌شده', '', '', '', '', m.accepted]);
    downloadBytes(`cover-${filenamePart(cover.no)}.xlsx`, workbookBytes(globalThis.XLSX, rows, { sheetName: 'Cover', bookType: 'xlsx' }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    toast('صورت روکش آماده شد.', 'ok');
  } catch (e) { toast(e.message || 'دانلود انجام نشد.', 'bad'); }
}

export async function readWorkbookGrid(file) {
  const X = globalThis.XLSX;
  if (!X) throw new Error('کتابخانهٔ اکسل بارگذاری نشد.');
  if (!file || typeof file.arrayBuffer !== 'function') throw new Error('فایل اکسل را انتخاب کنید.');
  if (file.size > 12 * 1024 * 1024) throw new Error('حجم فایل اکسل بیش از ۱۲ مگابایت است.');
  const wb = X.read(await file.arrayBuffer(), { type: 'array', cellFormula: false, bookVBA: false, sheetRows: 10001 });
  return wb.SheetNames.map(name => ({ name, rows: X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' }) }));
}

// Read the chart's code/name columns; an unknown layout must not replace the live chart.
export async function readChartFile(file) {
  const sheets = await readWorkbookGrid(file), rows = sheets[0]?.rows || [];
  if (rows.length > 10000) throw new Error('فایل کدینگ بیش از ۱۰ هزار سطر دارد؛ آن را به چند فایل تقسیم کنید.');
  const accounts = rows.slice(1).filter(r => /^\d{3,}$/.test(normal(r[0])) && normal(r[1])).map(r => ({ code: normal(r[0]), name: normal(r[1]), nature: normal(r[7]) }));
  if (!accounts.length) throw new Error('کد و نام معین در دو ستون اول پیدا نشد. الگوی فایل را بررسی کنید.');
  if (accounts.length > 5000) throw new Error('هر مرحله حداکثر ۵ هزار معین وارد می‌شود؛ فایل را به چند بخش تقسیم کنید.');
  const codes = new Set();
  for (const a of accounts) { if (codes.has(a.code)) throw new Error(`کد معین ${a.code} در فایل تکرار شده است.`); codes.add(a.code); }
  return accounts;
}

// This validates labels only; a matching header is not evidence that Sepidar accepted a file.
export async function inspectSepidarTemplate(file) {
  const sheets = await readWorkbookGrid(file);
  for (const sheet of sheets) for (let i = 0; i < Math.min(sheet.rows.length, 10); i++) {
    const row = sheet.rows[i];
    if (SEPIDAR_HEADERS.every((h, c) => normal(row[c]) === normal(h))) return { compatible: true, headerRow: i + 1, sheetName: sheet.name,
      headers: row.slice(0, 16).map(text), dateFormat: null, verified: false, note: 'عنوان ستون‌ها تطبیق دارد؛ قالب تاریخ و پذیرش عملی باید در نسخهٔ مقصد آزموده شود.' };
  }
  return { compatible: false, verified: false, note: 'الگو با ۱۶ ستون فعلی هم‌خوان نیست؛ پیش از خروجی، نگاشت آن باید تنظیم شود.' };
}
