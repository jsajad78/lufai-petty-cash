// Rule Engine: every amount, balance, limit and voucher line is computed here, in code.
// The AI never decides an amount or approves anything; it only suggests fields.
// All money is stored as integer RIAL.

export const DEFAULT_SETTINGS = {
  company: 'شرکت نمونه',
  displayUnit: 'rial',             // amounts are shown, entered and stored in rial
  ceiling: 500_000_000,            // سقف تنخواه هر تنخواه‌دار (۵۰ میلیون تومان)
  noInvoiceLimit: 2_000_000,       // تا این مبلغ فاکتور لازم نیست (۲۰۰ هزار تومان)
  slipRequired: true,              // فیش پرداخت برای پرداخت غیرنقدی بالای حد
  maxAgeDays: 60,                  // هزینهٔ قدیمی‌تر از این باید توضیح داشته باشد
  maxSingle: 0,                    // سقف یک قلم (۰ یعنی بدون سقف)
  pettyCode: '121503',             // معین تنخواه (نمونه؛ حسابدار تأیید کند)
  receivableCode: '',              // معین طلب/بدهی تنخواه‌دار
  nextCoverNo: 1,
  rulesConfirmed: false,
};

// Default petty-cash headings mapped to Zaryaal's Sepidar subsidiary (معین) codes; the accountant confirms or edits them.
export const DEFAULT_CATEGORIES = [
  { id: 'food', name: 'نان، پذیرایی و آبدارخانه', code: '611210', exempt: true, keywords: 'نان نانوایی چای قند شیرینی میوه آبدارخانه پذیرایی ناهار شام صبحانه آب معدنی' },
  { id: 'fuel', name: 'بنزین و سوخت', code: '611203', exempt: true, keywords: 'بنزین سوخت جایگاه گازوئیل CNG' },
  { id: 'commute', name: 'ایاب و ذهاب (تاکسی، اسنپ)', code: '611256', exempt: false, keywords: 'اسنپ تپسی تاکسی آژانس مترو ایاب ذهاب' },
  { id: 'post', name: 'پست، پیک و ارسال', code: '611206', exempt: false, keywords: 'پیک الوپیک پست پیشتاز تیپاکس چاپار ارسال مرسوله' },
  { id: 'freight', name: 'حمل و باربری', code: '611212', exempt: false, keywords: 'باربری وانت حمل کامیون' },
  { id: 'packing', name: 'انبارداری و بسته‌بندی', code: '611213', exempt: false, keywords: 'بسته بندی کارتن جعبه چسب نایلون انبار' },
  { id: 'office', name: 'ملزومات و نوشت‌افزار', code: '611204', exempt: false, keywords: 'کاغذ کارتریج خودکار لوازم التحریر پرینتر کلاسور تونر' },
  { id: 'repair', name: 'تعمیر و نگهداری', code: '611202', exempt: false, keywords: 'تعمیر سرویس لوله کش برقکار نقاش تعمیرات قطعه' },
  { id: 'telecom', name: 'تلفن و اینترنت', code: '611205', exempt: false, keywords: 'شارژ سیم کارت اینترنت بسته تلفن مودم' },
  { id: 'cleaning', name: 'نظافت و شوینده', code: '611210', exempt: false, keywords: 'شوینده دستمال نظافت مایع جارو' },
  { id: 'print', name: 'امور حقوقی، ثبتی و چاپ', code: '611214', exempt: false, keywords: 'چاپ کپی پرینت ثبت دفترخانه وکالت روزنامه رسمی' },
  { id: 'travel', name: 'سفر و مأموریت', code: '611245', exempt: false, keywords: 'هتل بلیط قطار هواپیما اتوبوس مأموریت اقامت' },
  { id: 'gift', name: 'هدایای برون‌سازمانی', code: '611211', exempt: false, keywords: 'هدیه گل دسته گل سبد' },
  { id: 'software', name: 'نرم‌افزار و سرور', code: '611216', exempt: false, keywords: 'نرم افزار اشتراک سرور هاست دامنه لایسنس' },
  { id: 'other', name: 'سایر هزینه‌های عملیاتی', code: '611238', exempt: false, keywords: '' },
];

export const METHODS = { cash: 'نقدی', card: 'کارتخوان', transfer: 'کارت به کارت/انتقال' };
export const STATUS = {
  needs_docs: 'نیازمند مدرک', ready: 'آماده روکش', in_cover: 'در روکش', approved: 'تأیید شده',
  rejected: 'رد شده', returned: 'برگشت برای اصلاح', void: 'لغو شده',
};

export const isInt = v => Number.isSafeInteger(v) && v > 0;

export function money(rial, unit = 'rial') {
  const v = unit === 'toman' ? Math.round(rial / 10) : rial;
  return v.toLocaleString('fa-IR') + (unit === 'toman' ? ' تومان' : ' ریال');
}

// Balance of one fund. Rejected/void expenses do not consume the fund.
export function fundBalance(charges, expenses) {
  const charged = charges.reduce((s, c) => s + c.amount, 0);
  const spent = expenses.filter(e => !['rejected', 'void'].includes(e.status)).reduce((s, e) => s + e.amount, 0);
  const approved = expenses.filter(e => e.status === 'approved').reduce((s, e) => s + e.amount, 0);
  const pending = expenses.filter(e => ['needs_docs', 'ready', 'in_cover', 'returned'].includes(e.status)).reduce((s, e) => s + e.amount, 0);
  return { charged, spent, approved, pending, balance: charged - spent };
}

// What the custodian must attach for this expense.
export function docRequirement(exp, settings, category) {
  if (category?.exempt) return { invoice: false, slip: false, reason: 'دستهٔ معاف (بدون مدرک)' };
  const above = exp.amount > settings.noInvoiceLimit;
  return {
    invoice: above,
    slip: Boolean(settings.slipRequired && above && exp.method && exp.method !== 'cash'),
    reason: above ? 'بالاتر از حد بدون فاکتور' : 'تا حد بدون فاکتور',
  };
}

// Check an expense. Returns blocking issues and warnings plus the resulting status.
export function checkExpense(exp, ctx) {
  const { settings, categories, today, others = [], balance = null, diffDays } = ctx;
  const category = categories.find(c => c.id === exp.categoryId);
  const blocks = [], warns = [];
  if (!isInt(exp.amount)) blocks.push('مبلغ معتبر نیست.');
  if (!exp.date) blocks.push('تاریخ هزینه مشخص نیست.');
  if (!exp.description?.trim()) blocks.push('شرح هزینه خالی است.');
  if (!category) blocks.push('سرفصل هزینه انتخاب نشده.');
  if (!METHODS[exp.method]) blocks.push('روش پرداخت مشخص نیست.');
  if (exp.date && today && exp.date > today) blocks.push('تاریخ هزینه در آینده است.');
  if (settings.maxSingle && exp.amount > settings.maxSingle) blocks.push('مبلغ از سقف یک قلم بیشتر است.');
  const need = docRequirement(exp, settings, category);
  const missing = [];
  if (need.invoice && !(exp.invoices?.length)) missing.push('فاکتور');
  if (need.slip && !(exp.slips?.length)) missing.push('فیش پرداخت');
  if (exp.date && today && diffDays && diffDays(exp.date, today) > settings.maxAgeDays) warns.push(`هزینه بیش از ${settings.maxAgeDays} روز قبل است.`);
  if (balance !== null && isInt(exp.amount) && exp.amount > balance) warns.push('مبلغ از ماندهٔ تنخواه بیشتر است؛ مازاد طلب تنخواه‌دار می‌شود.');
  const dup = others.find(o => o.id !== exp.id && !['rejected', 'void'].includes(o.status) && o.amount === exp.amount && o.date === exp.date);
  if (dup) warns.push('هزینه‌ای با همین مبلغ و تاریخ قبلاً ثبت شده (احتمال تکرار).');
  if (exp.ai && exp.ai.confidence < 0.6) warns.push('اطمینان دستیار به سرفصل پایین است؛ حسابدار بررسی کند.');
  if (exp.ai?.amountMismatch) warns.push('مبلغ فاکتور با مبلغ اعلامی فرق دارد.');
  const status = blocks.length ? 'invalid' : missing.length ? 'needs_docs' : 'ready';
  return { status, blocks, warns, missing, need };
}

// Charge cannot push the fund above its ceiling.
export function checkCharge(amount, balance, settings) {
  if (!isInt(amount)) return 'مبلغ شارژ معتبر نیست.';
  if (balance + amount > settings.ceiling) return `با این شارژ مانده از سقف ${money(settings.ceiling, settings.displayUnit)} بیشتر می‌شود.`;
  return '';
}
export const topUpAmount = (balance, settings) => Math.max(0, settings.ceiling - balance);

// Voucher for an approved cover: debit expense headings, credit the petty fund.
export function buildVoucher(cover, expenses, categories, settings, custodian) {
  const byKey = new Map();
  let rejected = 0;
  for (const e of expenses) {
    const d = cover.decisions?.[e.id];
    if (d?.status === 'rejected') { rejected += e.amount; continue; }
    const cat = categories.find(c => c.id === (d?.categoryId || e.categoryId));
    const key = (cat?.code || '') + '|' + (cat?.detail || '');
    const line = byKey.get(key) || { code: cat?.code || '', detail: cat?.detail || '', debit: 0, credit: 0, desc: cat?.name || '' , n: 0 };
    line.debit += e.amount; line.n += 1; byKey.set(key, line);
  }
  const lines = [...byKey.values()].map(l => ({ ...l, desc: `${l.desc} — ${l.n} قلم روکش ${cover.no}` }));
  const total = lines.reduce((s, l) => s + l.debit, 0);
  lines.push({ code: settings.pettyCode, detail: custodian?.detailCode || '', debit: 0, credit: total, desc: `تسویه روکش ${cover.no} تنخواه ${custodian?.name || ''}` });
  const debit = lines.reduce((s, l) => s + l.debit, 0), credit = lines.reduce((s, l) => s + l.credit, 0);
  const problems = [];
  if (debit !== credit) problems.push('سند تراز نیست.');
  if (lines.some(l => !l.code)) problems.push('کد معین بعضی اقلام خالی است.');
  if (!custodian?.detailCode) problems.push('تفصیلی تنخواه‌دار تعریف نشده.');
  return { lines, total, rejected, balanced: debit === credit, problems };
}

// Parse a Persian/English amount phrase with an explicit unit into rial.
const W = Object.fromEntries([
  'صفر یک دو سه چهار پنج شش هفت هشت نه ده یازده دوازده سیزده چهارده پانزده شانزده هفده هجده نوزده'.split(' ').map((w, i) => [w, i]),
  'بیست سی چهل پنجاه شصت هفتاد هشتاد نود'.split(' ').map((w, i) => [w, 20 + i * 10]),
  'صد دویست سیصد چهارصد پانصد ششصد هفتصد هشتصد نهصد'.split(' ').map((w, i) => [w, (i + 1) * 100]),
].flat());
const SC = { هزار: 1e3, میلیون: 1e6, میلیارد: 1e9, تومن: 0 };
export function normalizeDigits(s) { return String(s ?? '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک'); }
export function parseAmount(text) {
  const s = normalizeDigits(text).replace(/‌/g, ' ').replace(/[٬,]/g, '');
  const m = s.match(/((?:\d+(?:\.\d+)?|[؀-ۿ]+)(?:\s+(?:و\s+)?(?:\d+(?:\.\d+)?|[؀-ۿ]+))*)\s*(تومان|تومن|ریال)/);
  if (!m) return null;
  const unit = m[2] === 'ریال' ? 1 : 10;
  const toks = m[1].split(/\s+/).filter(t => t !== 'و');
  let total = 0, part = 0, used = false;
  for (const t of toks) {
    if (/^\d+(\.\d+)?$/.test(t)) { part += Number(t); used = true; }
    else if (t in W) { part += W[t]; used = true; }
    else if (SC[t]) { total += (part || 1) * SC[t]; part = 0; used = true; }
    else { total = 0; part = 0; used = false; }
  }
  const v = Math.round((total + part) * unit);
  return used && isInt(v) ? v : null;
}
