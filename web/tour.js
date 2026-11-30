const standard = [
  ['عکس بگیر و هزینه را ثبت کن', 'مبلغ و دسته را وارد کن. از فیش و فاکتور جداگانه عکس بگیر یا فایلشان را از گالری بفرست.', 'camera', 'attachment'],
  ['ضمائم به همان ردیف وصل می‌شوند', 'هر مدرک را بعداً در جزئیات هزینه و روکش می‌بینی. تا سقف مجاز حسابدار، ثبت با فیش تنها امکان‌پذیر است.', 'attachment', 'list'],
  ['روکش برای حسابدار آماده می‌شود', 'اگر مانده از حد تعیین‌شده کمتر شود، هزینه‌های آماده شماره روکش می‌گیرند. تحویل دستی هم از بخش روکش‌ها در دسترس است.', 'wallet', 'folder'],
];
const finance = [
  ['قواعد و شارژ را مشخص کن', 'سقف هر هزینه، سقف ثبت فقط با فیش و مانده بستن روکش را تنظیم کن. بعد شارژ تنخواه را ثبت کن.', 'settings', 'wallet'],
  ['هر ردیف را با ضمائمش بررسی کن', 'روکش‌های منتظر بررسی در کارتابل می‌آیند. فاکتور و فیش هر هزینه را از همان ردیف باز کن یا روکش را برای اصلاح برگردان.', 'list', 'check'],
  ['سند سپیدار را بگیر', 'پس از تأیید و تعیین شماره و تاریخ سند، خروجی XLS را دانلود و در بخش دریافت سند حسابداری سپیدار وارد کن.', 'folder', 'download'],
];
const seenHere = new Set();

export function tourSeen(accountant) {
  const key = 'lufai-petty-tour-v1-' + (accountant ? 'finance' : 'custodian');
  try { return seenHere.has(key) || localStorage.getItem(key) === 'done'; }
  catch { return seenHere.has(key); }
}

export function finishTour(accountant) {
  const key = 'lufai-petty-tour-v1-' + (accountant ? 'finance' : 'custodian');
  seenHere.add(key);
  try { localStorage.setItem(key, 'done'); } catch { /* The preference is optional. */ }
}

export function tourPage(accountant, page, icon, amount) {
  const steps = accountant ? finance : standard;
  const [name, text, from, to] = steps[page];
  const last = page === steps.length - 1;
  return '<div class="tour-content"><div class="tour-scene" aria-hidden="true"><div class="tour-object">' + icon(from) +
    '</div><span class="tour-track"><span></span><span></span><span></span></span><div class="tour-object tour-result">' +
    icon(to) + '</div></div><p class="tour-step">مرحله ' + amount(page + 1) + ' از ' + amount(steps.length) +
    '</p><h3>' + name + '</h3><p>' + text + '</p><div class="tour-actions">' +
    '<button class="btn secondary" type="button" data-action="tour-finish">رد کردن</button>' +
    (page ? '<button class="btn secondary" type="button" data-action="tour-prev">قبلی</button>' : '') +
    '<button class="btn primary" type="button" data-action="' + (last ? 'tour-finish">شروع کار' : 'tour-next">بعدی') +
    '</button></div></div>';
}
