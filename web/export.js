// Sepidar voucher export in the exact column layout of the company's import template
// (الگو سند), plus a cover statement. Amounts are written in rial.
import { state } from './store.js';
import { toast, memberName, catName } from './core.js';

export const SEPIDAR_HEADERS = ['نوع قلم', 'سند حسابداري شماره سند', 'سند حسابداري تاريخ', 'سند حسابداري توضيحات كل سند',
  'اقلام سند حسابداري كد معين', 'اقلام سند حسابداري كد تفصيلي', 'اقلام سند حسابداري بدهكار', 'اقلام سند حسابداري بستانكار',
  'اقلام سند حسابداري شرح قلم', 'اقلام سند حسابداري شماره پيگيري', 'اقلام سند حسابداري تاريخ پيگيري', 'IssueEntityName',
  'IssueEntityRef', 'اقلام سند حسابداري ارز', 'اقلام سند حسابداري مبلغ ارز', 'اقلام سند حسابداري نرخ ارز'];
const ENTITY = 'SG.Accounting.VoucherManagement.Common.DsVoucher, SG.Accounting.VoucherManagement.Common, Version=1.0.0.0, Culture=neutral, PublicKeyToken=null';
// Template dates are YY/MM/DD (e.g. 94/09/24).
export const sepidarDate = j => j ? j.slice(2) : '';

export function voucherRows(cover) {
  const v = cover.voucher, no = v.no || String(cover.seq || 1);
  const head = `روکش تنخواه ${cover.no} — ${memberName(cover.custodian)} — ${cover.from} تا ${cover.to}`;
  return v.lines.map(l => ['VoucherItem', no, sepidarDate(v.date), head, l.code, l.detail || '', l.debit || 0, l.credit || 0, l.desc, cover.no, sepidarDate(v.date), ENTITY, '1', '', '', '']);
}

async function save(filename, rows, sheet = 'Sheet1') {
  const X = globalThis.XLSX;
  if (!X) throw new Error('کتابخانهٔ اکسل بارگذاری نشد.');
  const ws = X.utils.aoa_to_sheet(rows);
  // Codes must stay text so leading zeros survive.
  for (let r = 1; r < rows.length; r++) for (const c of [1, 4, 5, 9]) { const a = X.utils.encode_cell({ r, c }); if (ws[a]) ws[a].t = 's'; }
  ws['!cols'] = rows[0].map(() => ({ wch: 18 }));
  const wb = X.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] }; X.utils.book_append_sheet(wb, ws, sheet);
  const data = X.write(wb, { bookType: 'xlsx', type: 'array' });
  const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportVoucher(cover) {
  try { await save(`sepidar-voucher-${cover.no}.xlsx`, [SEPIDAR_HEADERS, ...voucherRows(cover)]); toast('فایل سند سپیدار آماده شد.', 'ok'); }
  catch (e) { if (e?.code !== 'cancelled') toast(e.message || 'دانلود انجام نشد.', 'bad'); }
}

export async function exportCover(cover) {
  const items = state.expenses.filter(e => cover.items.includes(e.id));
  const rows = [['ردیف', 'تاریخ', 'شرح', 'سرفصل', 'کد معین', 'روش پرداخت', 'مبلغ (ریال)', 'فاکتور', 'فیش', 'نتیجه بررسی', 'توضیح']];
  items.forEach((e, i) => { const d = cover.decisions?.[e.id]; const cat = state.categories.find(c => c.id === (d?.categoryId || e.categoryId));
    rows.push([i + 1, e.date, e.description, catName(cat?.id), cat?.code || '', e.method, e.amount, e.invoices?.length || 0, e.slips?.length || 0, d?.status === 'rejected' ? 'رد' : cover.status === 'approved' ? 'تأیید' : '-', d?.reason || '']); });
  rows.push(['', '', 'جمع', '', '', '', items.reduce((s, e) => s + e.amount, 0)]);
  try { await save(`cover-${cover.no}.xlsx`, rows, 'Cover'); toast('صورت روکش آماده شد.', 'ok'); }
  catch (e) { if (e?.code !== 'cancelled') toast(e.message || 'دانلود انجام نشد.', 'bad'); }
}

// Read a Sepidar chart export (SpreadsheetML .xls or .xlsx): first column code, second name.
export async function readChartFile(file) {
  const X = globalThis.XLSX; if (!X) throw new Error('کتابخانهٔ اکسل بارگذاری نشد.');
  const wb = X.read(await file.arrayBuffer(), { type: 'array' });
  const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false });
  const fix = s => String(s ?? '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
  return rows.slice(1).filter(r => /^\d{3,}$/.test(fix(r[0]))).map(r => ({ code: fix(r[0]), name: fix(r[1]), nature: fix(r[7]) }));
}
