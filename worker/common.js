export class ClientError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const deny = () => { throw new ClientError('دسترسی به این عملیات را ندارید.', 403); };
export const missing = () => { throw new ClientError('این مورد پیدا نشد.', 404); };
export const now = () => new Date().toISOString();
export const parse = JSON.parse;
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
export const digits = value => String(value ?? '').replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15));
export const money = amount => new Intl.NumberFormat('fa-IR').format(amount);

export function clean(value, name, length = 100, required = true) {
  const result = String(value ?? '').trim();
  if ((required && !result) || result.length > length) throw new ClientError(name + ' را درست وارد کنید.');
  return result;
}

export function integer(value, name, min = 1, max = 1e12) {
  const text = digits(value).replace(/[٬,\s]/g, '');
  const result = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(result) || result < min || result > max) {
    throw new ClientError(name + ' را به‌صورت عدد صحیح وارد کنید.');
  }
  return result;
}

export function code(value, name, required = false) {
  const result = clean(digits(value), name, 32, required);
  if (result && !/^[0-9A-Za-z._/-]+$/.test(result)) throw new ClientError(name + ' معتبر نیست.');
  return result;
}

const persianCalendar = new Intl.DateTimeFormat('en-u-ca-persian', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tehran',
});

export function dateText(value) {
  const parts = Object.fromEntries(persianCalendar.formatToParts(value).map(p => [p.type, p.value]));
  return parts.year + '/' + parts.month + '/' + parts.day;
}

export function date(value) {
  const parts = digits(value).trim().match(/^(13\d{2}|14\d{2})\/(\d{1,2})\/(\d{1,2})$/);
  if (parts) {
    const [, y, m, d] = parts.map(Number);
    const julian = [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('/');
    const sinceNowruz = (m <= 6 ? (m - 1) * 31 : 186 + (m - 7) * 30) + d - 1;
    for (let offset = -2; offset <= 2; offset++) {
      const check = new Date(Date.UTC(y + 621, 2, 21 + sinceNowruz + offset, 12));
      if (dateText(check) === julian && julian <= dateText(new Date())) return julian;
    }
  }
  throw new ClientError('تاریخ شمسی معتبر وارد کنید. تاریخ نباید بعد از امروز باشد.');
}

export function uuid(value) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value ?? '')) {
    throw new ClientError('شناسه ثبت معتبر نیست. فرم را دوباره باز کنید.');
  }
  return value;
}

export function email(value) {
  const result = clean(value, 'ایمیل', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new ClientError('ایمیل معتبر وارد کنید.');
  return result;
}

export function stmt(db, sql, ...args) {
  return db.prepare(sql).bind(...args);
}

export async function rows(statement) {
  return (await statement.all()).results;
}
