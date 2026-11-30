import { dateText, escape as e, missing, money, parse } from './common.js';
import template from './sepidar-template.js';
import { writeXls } from './xls.js';

const methods = { transfer: 'حواله بانکی', paper: 'فیش کاغذی', card: 'کارتخوان', cash: 'نقدی' };
const statuses = { submitted: 'در انتظار بررسی', approved: 'تأیید شده', returned: 'برگشت برای اصلاح' };
const extension = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };
const coverNumber = cover => cover.number ?? cover.seq;
const encoder = new TextEncoder();

function fileDisposition(mode, name) {
  return mode + "; filename*=UTF-8''" + encodeURIComponent(name).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16));
}

export async function sendFile(bucket, file, download) {
  const object = await bucket.get(file.key);
  if (!object) missing();
  return new Response(object.body, { headers: {
    'Content-Type': file.type, 'Content-Length': String(file.bytes), 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': fileDisposition(download || ['application/pdf', 'image/heic', 'image/heif'].includes(file.type) ? 'attachment' : 'inline', file.name),
    'Cache-Control': 'private, no-store',
  } });
}

function evidenceLinks(item, bundled) {
  return [item.proof, ...item.invoices].map((file, index) => {
    const local = attachmentPath(item, file, index);
    const href = bundled ? local : '/api/file/' + file.key;
    const label = index ? (item.invoices.length > 1 ? 'فاکتور ' + money(index) : 'فاکتور') : 'مدرک پرداخت';
    return '<a href="' + e(href) + '">' + label + '</a>';
  }).join('، ') + (item.invoice_waiver_limit != null ? '<br><small>ثبت فقط با فیش، سقف مجاز ' + money(item.invoice_waiver_limit) + ' تومان</small>' : '');
}

function attachmentPath(item, file, index) {
  const name = index ? 'invoice-' + index : 'payment';
  return 'attachments/' + item.seq + '/' + name + '.' + extension[file.type];
}

export function coverPage(cover, bundled = false) {
  const s = cover.snapshot;
  const items = s.items.map((item, i) =>
    '<tr><td>' + money(i + 1) + '</td><td>' + e(item.date) + (item.created ? '<br><small>ثبت ' + dateText(new Date(item.created)) + '</small>' : '') +
    '</td><td>' + e(item.category_name) + (item.center_name ? '<br>' + e(item.center_name) + ' · ' + e(item.center_code) : '') +
    '</td><td>' + e(item.description) + (cover.decisions?.[item.seq] ? '<br><strong>' + (cover.flagged_total ? 'خط قرمز' : 'بدهی شخصی') + '</strong> ' + e(cover.decisions[item.seq]) : '') + '</td><td>' + e(methods[item.method]) + (item.reference ? '<br>' + e(item.reference) : '') +
    '</td><td class="num">' + money(item.amount) + '</td><td>' + evidenceLinks(item, bundled) + '</td></tr>').join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>روکش تنخواه ${money(coverNumber(cover))}</title><style>
    *{box-sizing:border-box}body{background:#f1f6f4;color:#142d29;font:15px Tahoma,sans-serif;margin:0;padding:24px}
    main{max-width:940px;margin:auto;background:#fff;padding:32px;border:1px solid #d4e1dc;border-radius:14px}
    header{border-bottom:2px solid #276457;padding-bottom:14px;margin-bottom:20px}h1{font-size:26px;margin:6px 0 0}
    small{color:#526762}section{display:flex;flex-wrap:wrap;gap:10px 32px;margin-bottom:18px}
    .table{overflow:auto}table{width:100%;border-collapse:collapse;text-align:right;font-size:13px}
    th,td{padding:10px 8px;border:1px solid #d4e1dc;vertical-align:top}th,tfoot{background:#edf6f1;font-weight:700}
    .num{white-space:nowrap}a{color:#1b6958;text-decoration:underline}.sign{border-top:1px solid #a9bcb5;padding-top:10px;flex:1;min-width:135px}
    footer{display:flex;gap:28px;flex-wrap:wrap;margin-top:55px}
    @media(max-width:600px){body{padding:5px}main{padding:14px}table{min-width:600px}}
    .print{margin:0 0 16px;padding:8px 14px;background:#1f6756;color:white;border:0;border-radius:7px;cursor:pointer;font:inherit}
    @page{size:A4;margin:12mm}@media print{body{padding:0;background:#fff}main{padding:0;border:0}table{width:100%;min-width:0}
    .print{display:none}.table{overflow:visible}tr{break-inside:avoid}a{text-decoration:none;color:inherit}thead{display:table-header-group}}
    </style>${bundled ? '' : '<script src="/print.js" defer></script>'}</head><body><main>${bundled ? '' : '<button type="button" class="print">چاپ یا ذخیره PDF</button>'}<header><small>${e(s.company || 'تنخواه لوفای')}</small>
    <h1>روکش تنخواه شماره ${money(coverNumber(cover))}</h1></header>
    <section><span>تنخواه‌دار <b>${e(s.custodian)}</b></span><span>تاریخ تحویل <b>${dateText(new Date(cover.created))}</b></span>
    <span>وضعیت <b>${statuses[cover.status]}</b></span>${cover.voucher_no ? '<span>سند سپیدار <b>' + money(cover.voucher_no) + '</b></span>' : ''}</section>
    ${cover.reason ? '<p>دلیل برگشت ' + e(cover.reason) + '</p>' : ''}
    ${cover.flagged_total ? '<p>مبلغ خطوط قرمز ' + money(cover.flagged_total) + ' تومان · هزینه پذیرفته‌شده ' + money(cover.total - cover.flagged_total) + ' تومان</p>' : ''}
    ${cover.debt_total ? '<p>بدهی شخصی ' + money(cover.debt_total) + ' تومان · هزینه پذیرفته‌شده ' + money(cover.total - cover.debt_total) + ' تومان</p>' : ''}
    <div class="table"><table><thead><tr><th>ردیف</th><th>تاریخ</th><th>دسته هزینه</th><th>شرح</th><th>پرداخت و مرجع</th><th>مبلغ (تومان)</th><th>ضمائم</th></tr></thead>
    <tbody>${items}</tbody><tfoot><tr><td colspan="5">جمع کل</td><td class="num">${money(cover.total)}</td><td>${money(s.items.reduce((n, i) => n + 1 + i.invoices.length, 0))} فایل</td></tr></tfoot></table></div>
    <footer><div class="sign">امضای تنخواه‌دار</div><div class="sign">بررسی حسابدار ${e(cover.reviewer_name || '')}</div><div class="sign">امضای تأییدکننده</div></footer>
    </main></body></html>`;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i;
  for (let j = 0; j < 8; j++) n = (n >>> 1) ^ (n & 1 ? 0xEDB88320 : 0);
  return n;
});
function crcUpdate(crc, bytes) {
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return crc;
}

function zipRecord(size, signature, fields, name = new Uint8Array()) {
  const result = new Uint8Array(size + name.length);
  const view = new DataView(result.buffer);
  view.setUint32(0, signature, true);
  for (const [offset, value, width] of fields) {
    if (width === 4) view.setUint32(offset, value, true);
    else view.setUint16(offset, value, true);
  }
  result.set(name, size);
  return result;
}

async function* zipEntries(entries) {
  const directory = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.path);
    const start = offset;
    const header = zipRecord(30, 0x04034b50, [[4, 20], [6, 0x0808], [12, 33], [26, name.length]], name);
    yield header;
    offset += header.length;
    let crc = 0xffffffff;
    let size = 0;
    for await (const chunk of await entry.open()) {
      crc = crcUpdate(crc, chunk);
      size += chunk.length;
      yield chunk;
    }
    crc ^= 0xffffffff;
    yield zipRecord(16, 0x08074b50, [[4, crc, 4], [8, size, 4], [12, size, 4]]);
    offset += size + 16;
    directory.push(zipRecord(46, 0x02014b50, [[4, 20], [6, 20], [8, 0x0808], [14, 33], [16, crc, 4],
      [20, size, 4], [24, size, 4], [28, name.length], [42, start, 4]], name));
  }
  for (const header of directory) yield header;
  const size = directory.reduce((total, header) => total + header.length, 0);
  yield zipRecord(22, 0x06054b50, [[8, entries.length], [10, entries.length], [12, size, 4], [16, offset, 4]]);
}

export function downloadBundle(cover, bucket) {
  const entries = [{ path: 'cover.html', open: () => [encoder.encode(coverPage(cover, true))] }];
  for (const item of cover.snapshot.items) {
    [item.proof, ...item.invoices].forEach((file, i) => {
      entries.push({ path: attachmentPath(item, file, i), async open() {
        const object = await bucket.get(file.key);
        if (!object) throw new Error('Archived attachment was not found');
        return object.body;
      } });
    });
  }
  const iterator = zipEntries(entries);
  const stream = new ReadableStream({
    async pull(controller) {
      const next = await iterator.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel() { return iterator.return(); },
  });
  return new Response(stream, { headers: {
    'Content-Type': 'application/zip', 'Cache-Control': 'private, no-store',
    'Content-Disposition': fileDisposition('attachment', 'LUFAI_Petty_' + coverNumber(cover) + '.zip'),
  } });
}

export function voucherFile(cover) {
  const allRows = [template.headers, ...parse(cover.voucher).map(line => [
    template.kind, cover.voucher_no, cover.voucher_date, 'روکش تنخواه شماره ' + coverNumber(cover),
    line.code, line.detail, line.debit, line.credit, line.description, line.reference,
    '', template.entity, template.entityRef, '', '', '',
  ])];
  return new Response(writeXls(template.sheet, allRows), { headers: {
    'Content-Type': 'application/vnd.ms-excel', 'Cache-Control': 'private, no-store',
    'Content-Disposition': fileDisposition('attachment', 'Sepidar_Voucher_' + cover.voucher_no + '.xls'),
  } });
}
