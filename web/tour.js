const standard = [
  ['عکس بگیر و هزینه را ثبت کن', 'مبلغ و دسته را وارد کن. از فیش و فاکتور جداگانه عکس بگیر یا فایلشان را از گالری بفرست.', 'camera', 'attachment'],
  ['ضمائم به همان ردیف وصل می‌شوند', 'هر مدرک را بعداً در جزئیات هزینه و روکش می‌بینی. تا سقف تعیین‌شده، ثبت با فیش کافی است.', 'attachment', 'list'],
  ['روکش برای حسابدار آماده می‌شود', 'اگر مانده از حد تعیین‌شده کمتر شود، هزینه‌های آماده شماره روکش می‌گیرند. تحویل دستی هم از بخش روکش‌ها در دسترس است.', 'wallet', 'folder'],
];
const accountant = [
  ['شارژ تنخواه را ثبت کن', 'نام تنخواه‌دار را بالای صفحه انتخاب کن و مبلغ واریز را در شارژها ثبت کن.', 'wallet', 'plus'],
  ['هر ردیف را با ضمائمش بررسی کن', 'روکش‌های منتظر بررسی در کارتابل می‌آیند. فاکتور و فیش هر هزینه را از همان ردیف باز کن یا روکش را برای اصلاح برگردان.', 'list', 'check'],
  ['سند را ثبت کن و فایل سپیدار را بگیر', 'کد معین هر ردیف از دسته‌بندی خودکار انتخاب شده است. شماره و تاریخ سند را تأیید کن؛ فایل XLS سپیدار همان لحظه دانلود می‌شود.', 'folder', 'download'],
];
const owner = [
  ['کاربران را فعال کن', 'برای ثبت‌نام‌های تازه در پنل مدیریت، نقش حسابدار یا تنخواه‌دار را تعیین کن.', 'settings', 'check'],
  ['قواعد ثبت و کدینگ را تعیین کن', 'سقف هزینه، دسته‌ها و مراکز هزینه را در پنل مدیریت ثبت کن.', 'settings', 'wallet'],
  ['اطلاعات هر بخش را مدیریت کن', 'در مدیریت داده‌ها می‌توانی موارد را پیدا کنی، تغییر بدهی یا پس از بررسی وابستگی‌ها حذف کنی.', 'list', 'check'],
];
const seenHere = new Set();
const tourKey = role => 'lufai-petty-tour-v2-' + role;

export function tourSeen(role) {
  const key = tourKey(role);
  try { return seenHere.has(key) || localStorage.getItem(key) === 'done'; }
  catch { return seenHere.has(key); }
}

export function finishTour(role) {
  const key = tourKey(role);
  seenHere.add(key);
  try { localStorage.setItem(key, 'done'); } catch { /* The preference is optional. */ }
}

export function tourPage(role, page, icon, amount) {
  const steps = ({ owner, accountant, custodian: standard })[role];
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
