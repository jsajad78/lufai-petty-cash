import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { SEPIDAR_HEADERS, workbookBytes, voucherRows, voucherExportProblems, sepidarDate, inspectSepidarTemplate } from '../web/export.js';
import { coverDocumentModel, renderCoverPacket, prepareAttachmentPages } from '../web/print.js';

const sample = () => ({ id: 'cover-test', no: 'TN-1405-1', custodian: 'test-user', from: '1405/09/01', to: '1405/09/11', status: 'approved', total: 2500000,
  items: ['expense-test'], decisions: {}, voucher: { no: '42', date: '1405/09/11', balanced: true, problems: [], lines: [
    { code: '006110', detail: '01001', desc: '=literal description', debit: 2500000, credit: 0 },
    { code: '001215', detail: '01002', desc: 'تنخواه آزمایشی', debit: 0, credit: 2500000 },
  ] }, snapshot: { settings: { company: 'شرکت آزمایشی' }, custodian: { name: 'کاربر آزمایشی', detailCode: '01002' }, categories: [{ id: 'office', name: 'ملزومات', code: '006110' }], items: [
    { id: 'expense-test', date: '1405/09/10', amount: 2500000, description: 'خرید لوازم', categoryId: 'office', method: 'card', paymentSource: 'petty_cash', invoices: [{ id: 'image-one', name: 'invoice.jpg', type: 'image/jpeg' }], slips: [{ id: 'pdf-one', name: 'slip.pdf', type: 'application/pdf' }] },
  ] } });

test('Sepidar export is genuine BIFF8 and preserves template cell types and identifiers', () => {
  const c = sample(), rows = [SEPIDAR_HEADERS, ...voucherRows(c)];
  const bytes = workbookBytes(XLSX, rows), buffer = Buffer.from(bytes);
  assert.equal(buffer.subarray(0, 8).toString('hex'), 'd0cf11e0a1b11ae1');
  const wb = XLSX.read(buffer, { type: 'buffer', cellFormula: true });
  assert.deepEqual(wb.SheetNames, ['Sheet1']);
  const ws = wb.Sheets.Sheet1;
  assert.deepEqual(XLSX.utils.sheet_to_json(ws, { header: 1 })[0], SEPIDAR_HEADERS);
  assert.equal(ws.B2.t, 'n'); assert.equal(ws.B2.v, 42);
  assert.equal(ws.C2.t, 's'); assert.equal(ws.C2.v, '05/09/11');
  assert.equal(ws.E2.t, 's'); assert.equal(ws.E2.v, '006110');
  assert.equal(ws.F2.t, 's'); assert.equal(ws.F2.v, '01001');
  assert.equal(ws.G2.t, 'n'); assert.equal(ws.G2.v, 2500000);
  assert.equal(ws.H3.v, 2500000);
  assert.equal(ws.I2.v, '=literal description'); assert.equal(ws.I2.f, undefined);
  assert.equal(ws.M2.t, 's'); assert.equal(ws.M2.v, '1');
});

test('export recalculates balance and blocks missing codes, negative amounts and missing voucher number', () => {
  const c = sample(); assert.deepEqual(voucherExportProblems(c), []);
  c.voucher.lines[1].credit = 2500001;
  assert.ok(voucherExportProblems(c).some(x => x.includes('تراز')));
  c.voucher.lines[1].credit = 2500000; c.voucher.lines[0].code = '';
  assert.ok(voucherExportProblems(c).some(x => x.includes('معین')));
  c.voucher.no = ''; assert.throws(() => voucherRows(c), /شماره/);
  c.voucher.lines[0].debit = -2500000;
  assert.ok(voucherExportProblems(c).some(x => x.includes('سطر')));
  c.status = 'submitted'; assert.ok(voucherExportProblems(c).some(x => x.includes('تأیید')));
});

test('export blocks unresolved mapping problems and duplicate voucher numbers in the same year', () => {
  const c = sample();
  c.voucher.problems = ['تفصیلی تنخواه لازم است'];
  assert.ok(voucherExportProblems(c).includes('تفصیلی تنخواه لازم است'));
  c.voucher.problems = [];
  assert.ok(voucherExportProblems(c, { accounts: [{ code: 'wrong' }] }).some(x => x.includes('کدینگ')));
  const other = structuredClone(c); other.id = 'other';
  assert.ok(voucherExportProblems(c, { covers: [c, other] }).some(x => x.includes('شماره')));
  other.voucher.date = '1404/09/11';
  assert.deepEqual(voucherExportProblems(c, { covers: [other] }), []);
});

test('date profile preserves the supplied YY format and supports an explicitly selected four-digit year', () => {
  assert.equal(sepidarDate('۱۴۰۵/۰۹/۱۱'), '05/09/11');
  assert.equal(sepidarDate('1405/09/11', 'YYYY/MM/DD'), '1405/09/11');
  assert.throws(() => sepidarDate('1405/13/01'), /تاریخ/);
  assert.throws(() => sepidarDate('1405/09/11', 'auto'), /قالب/);
});

test('fully rejected personal cover prints as final without a fake zero journal and cannot export a voucher', () => {
  const c = sample(); c.status = 'rejected'; c.voucher = null;
  c.snapshot.items[0].paymentSource = 'personal';
  c.snapshot.items[0].status = 'rejected';
  c.decisions['expense-test'] = { status: 'rejected', reason: 'خارج از موضوع شرکت' };
  const model = coverDocumentModel(c, {});
  assert.equal(model.total, 2500000); assert.equal(model.rejected, 2500000);
  assert.equal(model.accepted, 0); assert.equal(model.pending, 0);
  assert.equal(model.statusLabel, 'رد کامل بدون سند مالی');
  const html = renderCoverPacket(model);
  assert.doesNotMatch(html, /سند پیشنهادی برای سپیدار/);
  assert.match(html, /رد کامل بدون سند مالی/);
  assert.ok(voucherExportProblems(c).some(p => p.includes('کامل نیست')));
  assert.throws(() => voucherRows(c), /پیدا نشد/);
});

test('matching a template header does not claim successful native Sepidar import', async () => {
  globalThis.XLSX = XLSX;
  try {
    const bytes = workbookBytes(XLSX, [SEPIDAR_HEADERS, ...voucherRows(sample())]);
    const result = await inspectSepidarTemplate({ size: bytes.byteLength, arrayBuffer: async () => bytes });
    assert.equal(result.compatible, true); assert.equal(result.verified, false); assert.equal(result.dateFormat, null);
  } finally { delete globalThis.XLSX; }
});

test('print uses the immutable snapshot even after live expense, company and category change', () => {
  const c = sample(), data = { settings: { company: 'changed' }, expenses: [{ ...c.snapshot.items[0], amount: 1, description: 'changed' }], categories: [{ id: 'office', code: '99999', name: 'changed' }], members: [{ id: 'test-user', name: 'changed' }] };
  const model = coverDocumentModel(c, data);
  assert.equal(model.company, 'شرکت آزمایشی'); assert.equal(model.custodianName, 'کاربر آزمایشی');
  assert.equal(model.total, 2500000); assert.equal(model.items[0].code, '006110'); assert.equal(model.items[0].description, 'خرید لوازم');
  assert.equal(model.immutable, true); assert.deepEqual(model.notices, []);
  const legacy = { ...c, snapshot: undefined }, legacyModel = coverDocumentModel(legacy, data);
  assert.ok(legacyModel.notices.some(n => n.includes('قدیمی'))); assert.ok(legacyModel.notices.some(n => n.includes('مغایرت')));
});

test('print escapes financial text, deduplicates attachments and explains missing PDF pages', async () => {
  const c = sample(); c.snapshot.items[0].description = '<img src=x onerror=alert(1)>';
  c.snapshot.items[0].slips.push({ id: 'image-one', name: 'invoice.jpg', type: 'image/jpeg' });
  const model = coverDocumentModel(c, {}); assert.equal(model.documents.length, 2);
  let loads = 0;
  const attachments = await prepareAttachmentPages(model, { load: async id => { loads++; return `blob:https://example.invalid/${id}`; }, pdfRenderer: async () => { throw new Error('PDF محدودیت صفحه'); } });
  assert.equal(loads, 2); assert.equal(attachments[1].pages.length, 0); assert.match(attachments[1].error, /محدودیت/);
  const html = renderCoverPacket(model, { attachments, generatedAt: 'test' });
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/); assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /این بسته تا آن زمان کامل نیست/); assert.match(html, /PDF محدودیت صفحه/);
  assert.match(html, /دانلود اصل ضمیمه/); assert.doesNotMatch(html, /drive\.google/);
});

test('PDF pages stay in order and respect total-page budget; external file URLs are rejected', async () => {
  const model = coverDocumentModel(sample(), {}); let budget;
  const attachments = await prepareAttachmentPages(model, { load: async id => `blob:https://example.invalid/${id}`, maxPages: 4, pdfRenderer: async (url, opts) => { budget = opts.maxPages; return [{ url: 'data:image/png;base64,AAAA' }, { url: 'data:image/png;base64,BBBB' }]; } });
  assert.equal(budget, 3); assert.equal(attachments[1].pages.length, 2);
  const html = renderCoverPacket(model, { attachments }); assert.ok(html.indexOf('base64,AAAA') < html.indexOf('base64,BBBB'));
  const unsafe = await prepareAttachmentPages(model, { load: async () => 'https://public.example/file' });
  assert.ok(unsafe.every(a => !a.pages.length && a.error.includes('خصوصی')));
});
