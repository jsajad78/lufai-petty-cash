// Rule Engine: every amount, balance, limit and voucher line is computed here, in code.
// The AI never decides an amount or approves anything; it only suggests fields.
// All money is stored as integer RIAL.

export const DEFAULT_SETTINGS = {
  company: 'شرکت نمونه',
  displayUnit: 'rial',             // amounts are shown, entered and stored in rial
  ceiling: 500000000,            // سقف تنخواه هر تنخواه‌دار (۵۰ میلیون تومان)
  noInvoiceLimit: 2000000,       // تا این مبلغ فاکتور لازم نیست (۲۰۰ هزار تومان)
  slipRequired: true,              // فیش پرداخت برای پرداخت غیرنقدی بالای حد
  maxAgeDays: 60,                  // هزینهٔ قدیمی‌تر از این باید توضیح داشته باشد
  maxSingle: 0,                    // سقف یک قلم (۰ یعنی بدون سقف)
  pettyCode: '121503',             // معین تنخواه (نمونه؛ حسابدار تأیید کند)
  receivableCode: '',              // معین مطالبات از تنخواه‌دار بابت هزینه ردشده
  payableCode: '',                 // معین بدهی شرکت بابت پرداخت از جیب شخصی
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

export const PAYMENT_SOURCES = { petty_cash: 'از تنخواه شرکت', personal: 'از حساب شخصی' };
export const SETTLEMENT_KINDS = { cash_return: 'برگشت وجه تنخواه به شرکت', personal_reimbursement: 'پرداخت طلب شخصی توسط شرکت', rejected_recovery: 'وصول هزینه ردشده به تنخواه' };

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

// These are cash movements, not approvals. Rejecting a genuine payment does not
// put money back in the fund. Personal spending belongs to a separate payable.
export function sumRial(values) {
  return values.reduce((total, value) => {
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(total + value)) throw new Error('مبلغ خارج از محدودهٔ ریال صحیح است.');
    return total + value;
  }, 0);
}
export function fundBalance(charges, expenses, opening = null, settlements = []) {
  const cutoff = opening?.date || '';
  const after = row => !cutoff || row.date > cutoff;
  const effective = row => !['void', 'deleted'].includes(row.status);
  const cashExpenses = expenses.filter(e => effective(e) && e.paymentSource !== 'personal' && after(e));
  const cashCharges = charges.filter(c => effective(c) && after(c));
  const cashSettlements = settlements.filter(s => effective(s) && after(s));
  const personal = expenses.filter(e => effective(e) && e.paymentSource === 'personal');
  const amountOf = rows => sumRial(rows.map(e => e.amount));
  const charged = amountOf(cashCharges), spent = amountOf(cashExpenses);
  const approved = amountOf(cashExpenses.filter(e => e.status === 'approved'));
  const pending = amountOf(cashExpenses.filter(e => ['needs_docs', 'ready', 'in_cover', 'returned'].includes(e.status)));
  const rejected = amountOf(cashExpenses.filter(e => e.status === 'rejected'));
  const recovered = amountOf(cashSettlements.filter(s => s.kind === 'rejected_recovery'));
  const cashReturned = amountOf(cashSettlements.filter(s => s.kind === 'cash_return'));
  const personalSpent = amountOf(personal);
  const personalApproved = amountOf(personal.filter(e => e.status === 'approved'));
  const personalRejected = amountOf(personal.filter(e => e.status === 'rejected'));
  const personalPending = amountOf(personal.filter(e => ['needs_docs', 'ready', 'in_cover', 'returned'].includes(e.status)));
  const personalReimbursed = amountOf(settlements.filter(s => effective(s) && s.kind === 'personal_reimbursement'));
  const openingAmount = opening ? opening.amount : 0;
  const balance = sumRial([openingAmount, charged, -spent, recovered, -cashReturned]);
  return { charged, spent, approved, pending, balance, openingAmount, openingDate: cutoff,
    rejected, recovered, rejectedDebt: sumRial([rejected, -recovered]), cashReturned,
    personalSpent, personalApproved, personalPending, personalRejected, personalReimbursed,
    personalBalance: sumRial([personalApproved, -personalReimbursed]),
    ignoredBeforeCutoff: cutoff ? charges.filter(c => effective(c) && !after(c)).length + expenses.filter(e => effective(e) && e.paymentSource !== 'personal' && !after(e)).length : 0 };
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
  else if (category.active === false) blocks.push('سرفصل هزینه غیرفعال است.');
  if (exp.paymentSource && !PAYMENT_SOURCES[exp.paymentSource]) blocks.push('منبع پرداخت معتبر نیست.');
  if (!METHODS[exp.method]) blocks.push('روش پرداخت مشخص نیست.');
  if (exp.date && today && exp.date > today) blocks.push('تاریخ هزینه در آینده است.');
  if (settings.maxSingle && exp.amount > settings.maxSingle) blocks.push('مبلغ از سقف یک قلم بیشتر است.');
  const need = docRequirement(exp, settings, category);
  const missing = [];
  if (need.invoice && !(exp.invoices?.length)) missing.push('فاکتور');
  if (need.slip && !(exp.slips?.length)) missing.push('فیش پرداخت');
  if (exp.date && today && diffDays && diffDays(exp.date, today) > settings.maxAgeDays) warns.push(`هزینه بیش از ${settings.maxAgeDays} روز قبل است.`);
  if (exp.paymentSource !== 'personal' && balance !== null && isInt(exp.amount) && exp.amount > balance) warns.push('مبلغ از ماندهٔ تنخواه بیشتر است؛ منبع پرداخت و مانده را بررسی کنید. پرداخت شخصی باید جدا ثبت شود.');
  const dup = others.find(o => o.id !== exp.id && !['void', 'deleted'].includes(o.status) && o.amount === exp.amount && o.date === exp.date);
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

// Proposed accrual journal. Posted/accepted ERP status belongs to the backend.
// A rejected payment from company cash becomes a receivable; personal rejection
// creates no company liability. Missing mappings block use even if totals balance.
export function buildVoucher(cover, expenses, categories, settings, custodian, chart = {}) {
  const byKey = new Map(), problems = [];
  let rejected = 0, rejectedPetty = 0, rejectedPersonal = 0, accepted = 0, pettyCredit = 0, personalCredit = 0;
  const addLine = (code, detail, name, amount, sourceId) => {
    const key = String(code || '') + '|' + String(detail || '');
    const line = byKey.get(key) || { code: String(code || ''), detail: String(detail || ''), debit: 0, credit: 0, desc: name || '', n: 0, sourceIds: [] };
    line.debit = sumRial([line.debit, amount]); line.n += 1; line.sourceIds.push(sourceId); byKey.set(key, line);
  };
  const seen = new Set();
  for (const e of expenses) {
    if (!e.id || seen.has(e.id)) { problems.push('شناسهٔ هزینه تکراری یا خالی است.'); continue; }
    seen.add(e.id);
    if (!isInt(e.amount)) { problems.push('مبلغ هزینه ریال صحیح مثبت نیست.'); continue; }
    if (['void', 'deleted'].includes(e.status)) { problems.push('قلم حذف‌شده یا لغوشده در روکش است.'); continue; }
    const d = cover.decisions?.[e.id];
    const personal = e.paymentSource === 'personal';
    if (d?.status === 'rejected' || (!d && e.status === 'rejected')) {
      rejected = sumRial([rejected, e.amount]);
      if (personal) { rejectedPersonal = sumRial([rejectedPersonal, e.amount]); continue; }
      rejectedPetty = sumRial([rejectedPetty, e.amount]); pettyCredit = sumRial([pettyCredit, e.amount]);
      addLine(settings.receivableCode, custodian?.detailCode, 'مطالبات از تنخواه‌دار بابت هزینه ردشده', e.amount, e.id);
      if (!settings.receivableCode) problems.push('معین مطالبات از تنخواه‌دار برای هزینهٔ ردشده تعریف نشده.');
      continue;
    }
    const cat = categories.find(c => c.id === (d?.categoryId || e.categoryId));
    if (!cat || cat.active === false) problems.push('سرفصل بعضی اقلام انتخاب نشده یا غیرفعال است.');
    const code = d?.accountCode || e.accountCode || cat?.code || '';
    const detail = d?.detailCode ?? e.detailCode ?? cat?.detail ?? '';
    addLine(code, detail, cat?.name || 'هزینه', e.amount, e.id);
    accepted = sumRial([accepted, e.amount]);
    if (personal) personalCredit = sumRial([personalCredit, e.amount]);
    else pettyCredit = sumRial([pettyCredit, e.amount]);
  }
  const lines = [...byKey.values()].map(l => ({ ...l, desc: `${l.desc} — ${l.n} قلم روکش ${cover.no}` }));
  if (pettyCredit) lines.push({ code: String(settings.pettyCode || ''), detail: String(custodian?.detailCode || ''), debit: 0, credit: pettyCredit, desc: `تسویه روکش ${cover.no} تنخواه ${custodian?.name || ''}` });
  if (personalCredit) {
    lines.push({ code: String(settings.payableCode || ''), detail: String(custodian?.detailCode || ''), debit: 0, credit: personalCredit, desc: `بدهی شرکت بابت پرداخت شخصی؛ روکش ${cover.no}؛ ${custodian?.name || ''}` });
    if (!settings.payableCode) problems.push('معین بدهی شرکت بابت پرداخت شخصی تعریف نشده.');
  }
  const debit = sumRial(lines.map(l => l.debit)), credit = sumRial(lines.map(l => l.credit));
  if (debit !== credit) problems.push('سند تراز نیست.');
  if (lines.some(l => !/^\d{3,20}$/.test(l.code))) problems.push('کد معین بعضی اقلام خالی یا نامعتبر است.');
  if (lines.length && !custodian?.detailCode) problems.push('تفصیلی تنخواه‌دار تعریف نشده.');
  if (lines.some(l => l.detail && !/^\d{1,20}$/.test(l.detail))) problems.push('کد تفصیلی بعضی اقلام نامعتبر است.');
  if (chart.accounts?.length) {
    const codes = new Set(chart.accounts.map(a => String(a.code)));
    if (lines.some(l => !codes.has(l.code))) problems.push('کد معین سند در کدینگ تأییدشده وجود ندارد.');
  }
  if (chart.details?.length) {
    const codes = new Set(chart.details.map(a => String(a.code)));
    if (lines.some(l => l.detail && !codes.has(l.detail))) problems.push('کد تفصیلی سند در فهرست تأییدشده وجود ندارد.');
  }
  const uniqueProblems = [...new Set(problems)];
  return { lines, total: accepted, journalTotal: debit, debit, credit, rejected, rejectedPetty, rejectedPersonal,
    pettyCredit, personalCredit, balanced: debit === credit, valid: debit === credit && uniqueProblems.length === 0,
    problems: uniqueProblems };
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
  if ((s.match(/تومان|تومن|ریال/g) || []).length !== 1 || /-\s*\d/.test(s) || /نیم|نصف/.test(s)) return null;
  const m = s.match(/((?:\d+(?:\.\d+)?|[؀-ۿ]+)(?:\s+(?:و\s+)?(?:\d+(?:\.\d+)?|[؀-ۿ]+))*)\s*(تومان|تومن|ریال)/);
  if (!m) return null;
  const unit = m[2] === 'ریال' ? 1 : 10;
  const toks = m[1].split(/\s+/).filter(t => t !== 'و');
  // Exact decimal arithmetic: a value is n / 10^d with integer n, so '2.01 میلیون' is never lost to binary floats.
  const dec = t => { const [w, f = ''] = t.split('.'); return { n: Number(w + f), d: 10 ** f.length }; };
  const add = (a, b) => { const d = Math.max(a.d, b.d); return { n: a.n * (d / a.d) + b.n * (d / b.d), d }; };
  const times = (a, k) => (a.n * k) % a.d === 0 ? { n: (a.n * k) / a.d, d: 1 } : { n: NaN, d: 1 };
  let total = { n: 0, d: 1 }, part = { n: 0, d: 1 }, used = false;
  for (const t of toks) {
    if (/^\d+(\.\d+)?$/.test(t)) { part = add(part, dec(t)); used = true; }
    else if (t in W) { part = add(part, { n: W[t], d: 1 }); used = true; }
    else if (SC[t]) { total = add(total, times(part.n ? part : { n: 1, d: 1 }, SC[t])); part = { n: 0, d: 1 }; used = true; }
    else { total = { n: 0, d: 1 }; part = { n: 0, d: 1 }; used = false; }
  }
  const amount = add(total, part);
  // Small colloquial '50 toman' often means 50 thousand: ask, do not guess.
  if (unit === 10 && amount.n < 1000 * amount.d && !toks.some(t => SC[t])) return null;
  const v = times(amount, unit).n;
  return used && isInt(v) ? v : null;
}
