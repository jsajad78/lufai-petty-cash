// Private, snapshot-based print packets. Receipts never use public Drive links.
import { state, fileBlobUrl } from './store.js';
import { esc, toast, ltrCodes } from './core.js';
import { METHODS } from './rules.js';

const statusNames = { submitted: 'در انتظار بررسی', approved: 'تأییدشده', rejected: 'رد کامل بدون سند مالی', exported: 'خروجی گرفته‌شده', posted: 'ثبت‌شده در سپیدار', returned: 'برگشت برای اصلاح' };
const number = n => Number(n || 0).toLocaleString('fa-IR');
const text = v => String(v ?? '');
const finalStatus = s => ['approved', 'rejected', 'exported', 'posted'].includes(s);
const localAsset = url => typeof url === 'string' && (/^blob:/.test(url) || /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\r\n]+$/.test(url));

export function coverDocumentModel(cover, data = state) {
  if (!cover || !Array.isArray(cover.items)) throw new Error('روکش پیدا نشد.');
  const snap = cover.snapshot || {}, immutable = Array.isArray(snap.items);
  const source = immutable ? snap.items : (data.expenses || []).filter(e => cover.items.includes(e.id));
  const categories = snap.categories || data.categories || [], settings = snap.settings || data.settings || {};
  const member = snap.custodian || (data.members || []).find(m => (m.id || m.username) === cover.custodian) || {};
  const items = source.map(e => {
    const d = cover.decisions?.[e.id] || {}, cat = categories.find(c => c.id === (d.categoryId || e.categoryId)) || {};
    return { ...e, amount: Number(e.amount), categoryName: e.categoryName || cat.name || 'تعیین نشده', code: d.accountCode || e.accountCode || cat.code || '',
      methodLabel: METHODS[e.method] || e.method || '', sourceLabel: e.paymentSource === 'personal' ? 'وجه شخصی' : 'تنخواه',
      statusLabel: d.status === 'rejected' || e.status === 'rejected' ? 'ردشده' : finalStatus(cover.status) ? 'پذیرفته‌شده' : 'در انتظار بررسی',
      rejected: d.status === 'rejected' || e.status === 'rejected', reason: d.reason || '', invoices: e.invoices || [], slips: e.slips || [] };
  });
  if (items.some(e => !Number.isSafeInteger(e.amount) || e.amount <= 0)) throw new Error('مبلغ یکی از اقلام روکش معتبر نیست.');
  const total = items.reduce((s, e) => s + e.amount, 0), rejected = items.filter(e => e.rejected).reduce((s, e) => s + e.amount, 0);
  if (!Number.isSafeInteger(total)) throw new Error('جمع روکش خارج از محدودهٔ عدد معتبر است.');
  const notices = [];
  if (!immutable) notices.push('این روکش قدیمی فاقد تصویر ثابت زمان ارسال است؛ اطلاعات اقلام و تنظیمات از وضعیت فعلی بازیابی شده است.');
  if (items.length !== cover.items.length || new Set(items.map(e => e.id)).size !== new Set(cover.items).size || cover.items.some(id => !items.some(e => e.id === id))) notices.push('تعداد یا شناسهٔ اقلام بازیابی‌شده با فهرست روکش برابر نیست.');
  if (Number.isSafeInteger(Number(cover.total)) && Number(cover.total) !== total) notices.push('جمع اقلام با جمع ذخیره‌شدهٔ روکش مغایرت دارد.');
  const documents = [], index = new Map();
  items.forEach((e, i) => [['invoice', e.invoices], ['slip', e.slips]].forEach(([kind, files]) => files.forEach(f => {
    if (!f?.id) { notices.push(`ضمیمهٔ قلم ${i + 1} فاقد شناسه است.`); return; }
    let doc = index.get(f.id);
    if (!doc) { doc = { id: text(f.id), name: text(f.name || 'ضمیمه'), type: text(f.type), references: [], number: documents.length + 1 }; index.set(f.id, doc); documents.push(doc); }
    doc.references.push({ item: i + 1, kind, expenseId: e.id });
  })));
  return { id: cover.id, no: text(cover.no), company: text(settings.company || 'نام شرکت تعیین نشده'), custodianName: text(member.name || 'نامشخص'),
    detailCode: text(member.detailCode), from: text(cover.from), to: text(cover.to), status: cover.status, statusLabel: cover.posted ? 'ثبت در سپیدار اعلام شده' : statusNames[cover.status] || text(cover.status),
    submittedDate: text(cover.submittedDate), reviewedDate: text(cover.reviewedDate), reviewedBy: text(snap.reviewedByName || (data.members || []).find(m => (m.id || m.username) === cover.reviewedBy)?.name || cover.reviewedBy),
    items, documents, total, rejected, accepted: finalStatus(cover.status) ? total - rejected : 0,
    pending: finalStatus(cover.status) ? 0 : total - rejected, voucher: cover.voucher || null, notices: [...new Set(notices)], immutable };
}

const styles = `
@page{size:A4 portrait;margin:13mm 11mm 15mm}
*{box-sizing:border-box}body{font-family:Vazirmatn,Tahoma,Arial,sans-serif;direction:rtl;color:#17223c;background:#eef0f5;margin:0;font-size:12px;line-height:1.75}
main{max-width:210mm;margin:20px auto;background:#fff;padding:15mm;box-shadow:0 4px 30px #18264420}h1{font-size:23px;margin:0}h2{font-size:16px;margin:0 0 7px}h3{font-size:13px;margin:5px 0}.eyebrow{font-size:11px;color:#625b87;letter-spacing:1px}header{border-bottom:3px solid #6f46db;padding-bottom:10px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:start;gap:12px}.brand{font-size:20px;font-weight:bold;color:#6f46db;direction:ltr}.meta{display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;margin:12px 0}.meta b{display:inline-block;min-width:80px;color:#5a6070}.totals{display:flex;gap:10px;flex-wrap:wrap;margin:15px 0}.totals div{flex:1;background:#f4f1fb;border:1px solid #e5def6;border-radius:6px;padding:8px;min-width:100px}.totals strong{display:block;font-size:16px}.totals span{font-size:11px;color:#5d5c6e}table{width:100%;border-collapse:collapse;font-size:11px;margin:8px 0;table-layout:auto}th,td{border:1px solid #d5d9e3;padding:6px;vertical-align:top;overflow-wrap:anywhere}th{background:#f0edf7;text-align:right}thead{display:table-header-group}tfoot{display:table-footer-group}tr{break-inside:avoid}.num{direction:ltr;text-align:left;white-space:nowrap;font-variant-numeric:tabular-nums}.date{direction:ltr;white-space:nowrap}.muted{color:#697180;font-size:10px}.warning{background:#fff4d8;border:1px solid #dba743;padding:9px;margin:10px 0}.error{background:#fff0ee;border-color:#c84a3b;color:#8f2f25}.signatures{display:flex;justify-content:space-around;gap:15px;margin-top:30px;break-inside:avoid}.signatures div{flex:1;text-align:center;border-top:1px solid #9299a8;padding-top:8px;min-height:60px}.section{margin-top:20px}.attachment{break-before:page;page-break-before:always}.attachment img{display:block;max-width:100%;max-height:236mm;object-fit:contain;margin:12px auto}.attachment h2{font-size:14px}.attachment .context{font-size:11px;border-bottom:1px solid #ccd1dc;padding-bottom:7px}.attachment-links a{display:inline-block;margin:4px 10px 4px 0}.toolbar{position:sticky;top:0;background:#17223c;color:white;padding:12px;display:flex;justify-content:center;align-items:center;gap:12px;z-index:5;flex-wrap:wrap}.toolbar button{font:inherit;background:#8058e5;color:#fff;border:0;border-radius:5px;padding:8px 20px;cursor:pointer}.toolbar button:disabled{opacity:.5;cursor:wait}.toolbar .close{background:#384158}a{color:#4d2fa0}footer{margin-top:15px;border-top:1px solid #d5d9e3;padding-top:6px;font-size:9px;color:#606879}
@media print{body{background:white;font-size:11px}.toolbar{display:none!important}main{max-width:none;box-shadow:none;padding:0;margin:0}.screen-only{display:none!important}a{color:inherit;text-decoration:none}.totals div,th{-webkit-print-color-adjust:exact;print-color-adjust:exact}.signatures{margin-top:25px}}
`;

function attachmentContext(doc) { return doc.references.map(r => `قلم ${number(r.item)} · ${r.kind === 'slip' ? 'فیش پرداخت' : 'فاکتور'}`).join(' / '); }

export function renderCoverPacket(model, { attachments = [], generatedAt = '', loading = false } = {}) {
  const byId = new Map(attachments.map(a => [a.id, a])), failed = model.documents.filter(d => !byId.get(d.id)?.pages?.length);
  const warnings = [...model.notices];
  if (failed.length) warnings.push(`${number(failed.length)} ضمیمه در صفحات چاپی درج نشده است. اصل آن‌ها را جداگانه چاپ و به روکش اضافه کنید؛ این بسته تا آن زمان کامل نیست.`);
  const bodyRows = model.items.map((e, i) => `<tr><td>${number(i + 1)}</td><td class="date">${esc(e.date)}</td><td>${esc(e.description)}${e.vendor ? `<div class="muted">فروشنده: ${esc(e.vendor)}</div>` : ''}${e.invoiceNo ? `<div class="muted">شماره فاکتور: ${esc(e.invoiceNo)}</div>` : ''}</td><td>${esc(e.categoryName)}<div class="muted">${esc(e.code)}</div></td><td>${esc(e.methodLabel)}<div class="muted">${esc(e.sourceLabel)}</div></td><td class="num">${number(e.amount)}</td><td>${esc(e.statusLabel)}${e.reason ? `<div class="muted">${esc(e.reason)}</div>` : ''}</td></tr>`).join('');
  const manifest = model.documents.length ? `<section class="section"><h2>فهرست ضمائم</h2><table><thead><tr><th>ضمیمه</th><th>نام فایل و ارتباط با اقلام</th><th>وضعیت چاپ</th></tr></thead><tbody>${model.documents.map(d => {
    const a = byId.get(d.id), pages = a?.pages?.length || 0;
    return `<tr><td>${number(d.number)}</td><td>${esc(d.name)}<div class="muted">${esc(attachmentContext(d))}</div></td><td>${pages ? `${number(pages)} صفحه` : `<strong>درج نشده</strong><div>${esc(a?.error || 'بارگذاری نشده')}</div>`}</td></tr>`;
  }).join('')}</tbody></table></section>` : '<p class="muted">ضمیمه‌ای در این روکش ثبت نشده است.</p>';
  const v = model.voucher;
  const journal = v?.lines ? `<section class="section"><h2>سند پیشنهادی برای سپیدار</h2><p>شماره: ${esc(v.no || 'تعیین نشده')} · تاریخ: ${esc(v.date || 'تعیین نشده')}</p><table><thead><tr><th>معین</th><th>تفصیلی</th><th>شرح</th><th>بدهکار (ریال)</th><th>بستانکار (ریال)</th></tr></thead><tbody>${v.lines.map(l => `<tr><td>${esc(l.code)}</td><td>${esc(l.detail)}</td><td>${esc(ltrCodes(l.desc))}</td><td class="num">${l.debit ? number(l.debit) : '—'}</td><td class="num">${l.credit ? number(l.credit) : '—'}</td></tr>`).join('')}<tr><th colspan="3">جمع</th><th class="num">${number(v.lines.reduce((s, l) => s + Number(l.debit || 0), 0))}</th><th class="num">${number(v.lines.reduce((s, l) => s + Number(l.credit || 0), 0))}</th></tr></tbody></table><p class="muted">خروجی گرفتن یا چاپ این سند به معنی ثبت و پذیرش آن در سپیدار نیست.</p></section>` : '';
  const documentPages = model.documents.map(d => {
    const a = byId.get(d.id);
    return (a?.pages || []).map((p, index) => `<section class="attachment"><h2>${esc(model.company)} · روکش ${esc(ltrCodes(model.no))} · ضمیمه ${number(d.number)}${a.pages.length > 1 ? ` · صفحه ${number(index + 1)} از ${number(a.pages.length)}` : ''}</h2><div class="context">${esc(d.name)} · ${esc(attachmentContext(d))}</div>${localAsset(p.url) ? `<img src="${esc(p.url)}" alt="${esc(d.name)}؛ صفحه ${index + 1}">` : '<div class="warning error">منبع تصویر معتبر نیست؛ این صفحه چاپ نشده است.</div>'}</section>`).join('');
  }).join('');
  const links = model.documents.map(d => { const a = byId.get(d.id); return localAsset(a?.originalUrl) ? `<a href="${esc(a.originalUrl)}" download="${esc(d.name)}">دانلود اصل ضمیمه ${number(d.number)}: ${esc(d.name)}</a>` : ''; }).join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>روکش ${esc(ltrCodes(model.no))} — ${esc(model.company)}</title><style>${styles}</style></head><body><div class="toolbar"><span id="print-state">${loading ? 'در حال آماده‌سازی ضمائم…' : failed.length ? 'بسته دارای ضمیمهٔ چاپ‌نشده است' : 'روکش و ضمائم آماده‌اند'}</span><button id="print-packet" ${loading ? 'disabled' : ''}>چاپ / ذخیره PDF</button><button id="close-packet" class="close">بستن</button></div><main><header><div><div class="eyebrow">صورت هزینه و مدارک تنخواه</div><h1>${esc(model.company)}</h1><h2>روکش ${esc(ltrCodes(model.no))}</h2></div><div class="brand">LUFAI</div></header><div class="meta"><div><b>تنخواه‌دار:</b> ${esc(model.custodianName)}</div><div><b>تفصیلی:</b> ${esc(model.detailCode || 'تعیین نشده')}</div><div><b>بازه:</b> ${esc(model.from)} تا ${esc(model.to)}</div><div><b>وضعیت:</b> ${esc(model.statusLabel)}</div><div><b>ارسال:</b> ${esc(model.submittedDate || '—')}</div><div><b>بررسی:</b> ${esc(model.reviewedDate || '—')} ${esc(model.reviewedBy)}</div></div>${warnings.map(w => `<div class="warning">${esc(w)}</div>`).join('')}<div class="totals"><div><span>جمع اقلام (ریال)</span><strong>${number(model.total)}</strong></div><div><span>پذیرفته‌شده (ریال)</span><strong>${number(model.accepted)}</strong></div><div><span>ردشده (ریال)</span><strong>${number(model.rejected)}</strong></div>${model.pending ? `<div><span>در انتظار بررسی (ریال)</span><strong>${number(model.pending)}</strong></div>` : ''}</div><table><thead><tr><th>#</th><th>تاریخ</th><th>شرح هزینه</th><th>سرفصل / معین</th><th>پرداخت</th><th>مبلغ (ریال)</th><th>نتیجه</th></tr></thead><tbody>${bodyRows}</tbody><tfoot><tr><th colspan="5">جمع ${number(model.items.length)} قلم</th><th class="num">${number(model.total)}</th><th></th></tr></tfoot></table>${manifest}${journal}<div class="signatures"><div>تنخواه‌دار<br>${esc(model.custodianName)}</div><div>حسابدار / بررسی‌کننده</div><div>مدیر تأییدکننده</div></div><footer>لوفای · واحد تمام مبالغ: ریال · زمان تهیه: ${esc(generatedAt)} · مرجع روکش: ${esc(model.id)}</footer><section class="screen-only attachment-links"><h3>اصل فایل‌ها</h3>${links}</section>${documentPages}</main></body></html>`;
}

let pdfLibrary;
async function loadPdfLibrary() {
  const base = globalThis.LUFAI_PDF_BASE;
  if (!base || base !== '/vendor/') throw new Error('برای چاپ یکپارچهٔ PDF، نسخهٔ اختصاصی وب‌اپ را باز کنید؛ این فایل در اجرای مستقیم گوگل جداگانه چاپ می‌شود.');
  if (!pdfLibrary) pdfLibrary = import(/* @vite-ignore */ `${base}pdf.mjs`).then(lib => { lib.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.mjs`; return lib; }).catch(e => { pdfLibrary = null; throw e; });
  return { lib: await pdfLibrary, base };
}

export async function renderPdfPages(originalUrl, { maxPages = 30, library = loadPdfLibrary, createCanvas = () => document.createElement('canvas') } = {}) {
  if (!localAsset(originalUrl)) throw new Error('منبع PDF خصوصی معتبر نیست.');
  const { lib, base } = await library(), response = await fetch(originalUrl);
  if (!response.ok) throw new Error('دریافت PDF انجام نشد.');
  const data = await response.arrayBuffer();
  if (data.byteLength > 8 * 1024 * 1024) throw new Error('PDF بیش از ۸ مگابایت است.');
  const task = lib.getDocument({ data: new Uint8Array(data), isEvalSupported: false, enableXfa: false,
    cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`,
    canvasMaxAreaInBytes: 16000000, stopAtErrors: true, useSystemFonts: true });
  let doc;
  const timeout = setTimeout(() => { task.destroy().catch(() => {}); }, 45000);
  try {
    doc = await task.promise;
    if (doc.numPages > maxPages) throw new Error(`این PDF ${doc.numPages} صفحه دارد؛ سقف باقی‌ماندهٔ بسته ${maxPages} صفحه است. اصل فایل را جداگانه چاپ کنید.`);
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), v = page.getViewport({ scale: 1 });
      const scale = Math.min(1.8, 1600 / v.width, 2200 / v.height, Math.sqrt(3000000 / (v.width * v.height)));
      const viewport = page.getViewport({ scale }), canvas = createCanvas();
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d');
      await page.render({ canvasContext: context, viewport, background: '#ffffff' }).promise;
      pages.push({ url: canvas.toDataURL('image/jpeg', 0.94) });
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
    return pages;
  } finally { clearTimeout(timeout); await task.destroy(); }
}

export async function prepareAttachmentPages(model, { load = fileBlobUrl, pdfRenderer = renderPdfPages, maxPages = 80, onProgress = () => {}, cancelled = () => false } = {}) {
  const attachments = []; let pageCount = 0;
  for (const doc of model.documents) {
    if (cancelled()) throw new Error('چاپ لغو شد.');
    const a = { id: doc.id, pages: [], originalUrl: '', error: '' };
    try {
      if (pageCount >= maxPages) throw new Error('ظرفیت ۸۰ صفحهٔ ضمائم پر شده است؛ این فایل را جداگانه چاپ کنید.');
      a.originalUrl = await load(doc.id);
      if (!localAsset(a.originalUrl)) throw new Error('آدرس خصوصی فایل معتبر نیست.');
      if (/^image\/(?:png|jpeg|webp|gif)$/.test(doc.type)) a.pages = [{ url: a.originalUrl }];
      else if (doc.type === 'application/pdf') a.pages = await pdfRenderer(a.originalUrl, { maxPages: Math.min(30, maxPages - pageCount) });
      else throw new Error('این نوع فایل باید جداگانه چاپ شود.');
      if (!a.pages.length || a.pages.some(p => !localAsset(p.url))) { a.pages = []; throw new Error('صفحهٔ قابل چاپ از ضمیمه دریافت نشد.'); }
      pageCount += a.pages.length;
    } catch (e) { a.error = e?.message || 'بارگذاری ضمیمه انجام نشد.'; }
    attachments.push(a); onProgress(attachments.length, model.documents.length);
  }
  return attachments;
}

export async function printCover(cover) {
  let win;
  try {
    const model = coverDocumentModel(cover, state);
    win = window.open('', '_blank');
    if (!win) throw new Error('مرورگر پنجرهٔ چاپ را مسدود کرده است؛ باز شدن پنجره برای این سایت را مجاز کنید.');
    win.opener = null;
    const generatedAt = new Date().toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' });
    const write = html => { win.document.open(); win.document.write(html); win.document.close(); };
    write(renderCoverPacket(model, { generatedAt, loading: true }));
    win.document.getElementById('close-packet').onclick = () => win.close();
    const attachments = await prepareAttachmentPages(model, { cancelled: () => win.closed, onProgress: (done, total) => { if (!win.closed) win.document.getElementById('print-state').textContent = `آماده‌سازی ضمائم ${number(done)} از ${number(total)}`; } });
    if (win.closed) return;
    write(renderCoverPacket(model, { attachments, generatedAt, loading: true }));
    const images = [...win.document.images];
    const results = await Promise.allSettled(images.map(img => new Promise((resolve, reject) => {
      if (img.complete) return img.naturalWidth ? resolve() : reject(new Error('image'));
      const timeout = setTimeout(() => reject(new Error('image timeout')), 15000);
      img.onload = () => { clearTimeout(timeout); resolve(); }; img.onerror = () => { clearTimeout(timeout); reject(new Error('image')); };
    })));
    if (win.closed) return;
    const failures = results.filter(r => r.status === 'rejected').length + attachments.filter(a => !a.pages.length).length;
    const button = win.document.getElementById('print-packet'); button.disabled = false;
    win.document.getElementById('print-state').textContent = failures ? 'بسته کامل نیست؛ خطای ضمائم را پیش از چاپ بررسی کنید' : 'روکش و همهٔ ضمائم آمادهٔ چاپ‌اند';
    if (results.some(r => r.status === 'rejected')) {
      const warning = win.document.createElement('div'); warning.className = 'warning error'; warning.textContent = 'بعضی تصویرها در مرورگر باز نشدند. بستهٔ چاپی کامل نیست؛ اصل فایل‌ها را جداگانه چاپ کنید.';
      win.document.querySelector('main').prepend(warning);
    }
    button.onclick = () => { win.focus(); win.print(); };
    win.document.getElementById('close-packet').onclick = () => win.close();
    win.focus();
  } catch (e) { if (win && !win.closed) { const status = win.document.getElementById('print-state'); if (status) status.textContent = e.message; } toast(e.message || 'آماده‌سازی چاپ انجام نشد.', 'bad'); }
}
