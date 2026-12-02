// Jalali (Shamsi) calendar helpers. Dates are stored as 'YYYY/MM/DD' Jalali strings,
// which sort correctly as text.
const div = (a, b) => Math.trunc(a / b);
const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];

function jalCal(jy) {
  let bl = BREAKS.length, gy = jy + 621, leapJ = -14, jp = BREAKS[0], jm, jump, leap, n, i;
  for (i = 1; i < bl; i++) { jm = BREAKS[i]; jump = jm - jp; if (jy < jm) break; leapJ += div(jump, 33) * 8 + div(jump % 33, 4); jp = jm; }
  n = jy - jp; leapJ += div(n, 33) * 8 + div((n % 33) + 3, 4);
  if (jump % 33 === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  leap = ((((n + 1) % 33) - 1) % 4); if (leap === -1) leap = 4;
  return { leap, gy, march };
}
function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * ((gm + 9) % 12) + 2, 5) + gd - 34840408;
  return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
}
function d2g(jdn) {
  let j = 4 * jdn + 139361631; j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(j % 1461, 4) * 5 + 308, gd = div(i % 153, 5) + 1, gm = (div(i, 153) % 12) + 1, gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return [gy, gm, gd];
}
function j2d(jy, jm, jd) { const r = jalCal(jy); return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1; }
function d2j(jdn) {
  const gy = d2g(jdn)[0]; let jy = gy - 621; const r = jalCal(jy), jdn1f = g2d(gy, 3, r.march); let jd, jm, k = jdn - jdn1f;
  if (k >= 0) { if (k <= 185) { jm = 1 + div(k, 31); jd = (k % 31) + 1; return [jy, jm, jd]; } k -= 186; }
  else { jy -= 1; k += 179; if (r.leap === 1) k += 1; }
  jm = 7 + div(k, 30); jd = (k % 30) + 1; return [jy, jm, jd];
}
const pad = n => String(n).padStart(2, '0');
export const fmt = ([y, m, d]) => `${y}/${pad(m)}/${pad(d)}`;
export function toJalali(date = new Date()) { return fmt(d2j(g2d(date.getFullYear(), date.getMonth() + 1, date.getDate()))); }
export function todayJ(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tehran', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now);
  const value = kind => Number(parts.find(p => p.type === kind).value);
  return fmt(d2j(g2d(value('year'), value('month'), value('day'))));
}
export function isLeap(jy) { return jalCal(jy).leap === 0; }
export function monthDays(jy, jm) { return jm <= 6 ? 31 : jm <= 11 ? 30 : isLeap(jy) ? 30 : 29; }
export function parseJ(text) {
  const m = String(text ?? '').trim().replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).match(/^(1[34]\d{2})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > monthDays(y, mo)) return null;
  return fmt([y, mo, d]);
}
export function addDaysJ(j, days) { const [y, m, d] = j.split('/').map(Number); return fmt(d2j(j2d(y, m, d) + days)); }
export function diffDaysJ(a, b) { const p = s => s.split('/').map(Number); return j2d(...p(b)) - j2d(...p(a)); }
const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
export function prettyJ(j) { if (!j) return ''; const [y, m, d] = j.split('/').map(Number); return `${faNum(d)} ${MONTHS[m - 1]} ${faNum(y)}`; }
export function monthStartJ(j) { return j.slice(0, 8) + '01'; }
export const faNum = v => String(v).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
