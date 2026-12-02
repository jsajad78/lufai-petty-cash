// The petty-cash agent. DeepSeek reads the message and the photos and proposes a plan
// as JSON; code validates every field against the Rule Engine; the person confirms.
import { parseAmount, normalizeDigits, isInt } from './rules.js';
import { parseJ, addDaysJ } from './jalali.js';

import { call, state } from './store.js';

export const aiReady = () => Boolean(state.ai);

// The server runs the agent (DeepSeek + authorized read tools, Agent.gs). If the key is missing,
// the daily limit is reached or the call fails, the rule-based parser below answers instead.
export async function think({ text, fileIds = [], ctx, history = '', fund = '', drafts = [], pendingCharge = null }) {
  const localContext = { ...ctx, pendingCharge };
  if (state.ai) {
    try {
      const plan = await call('agent', { text, fileIds, history, fund, drafts: drafts.slice(0, 3), pendingCharge });
      if (!plan?.fallback) return sanitize(plan, text, ctx);
      const local = localThink(text, localContext);
      local.note = plan.reason === 'limit' ? 'سقف روزانهٔ دستیار هوشمند پر شده؛ با موتور قاعده پاسخ دادم.' : 'دستیار هوشمند تنظیم نشده؛ با موتور قاعده پاسخ دادم.';
      return local;
    } catch (e) {
      const local = localThink(text, localContext);
      local.note = 'دستیار هوشمند در دسترس نبود؛ با موتور قاعده پاسخ دادم.';
      return local;
    }
  }
  const local = localThink(text, localContext);
  local.note = 'دستیار هوشمند هنوز تنظیم نشده؛ این پیشنهاد با قواعد ساده ساخته شده است.';
  return local;
}

const num = v => { if (v === null || v === undefined || v === '') return null; const n = Number(normalizeDigits(v)); return isInt(n) && n > 0 ? n : null; };
// Colloquial small Toman amounts may mean thousands or millions. Ask rather than guess.
export function unambiguousAmount(text) {
  const s = normalizeDigits(text), n = parseAmount(s);
  if (!n || !/ریال|تومان|تومن/.test(s)) return null;
  if (/تومان|تومن/.test(s) && n < 10000 && !/هزار|میلیون|میلیارد/.test(s)) return null;
  return n;
}
// Never trust model output blindly: coerce types and cross-check the amount the person typed.
export function sanitize(p, text, ctx) {
  const ids = new Set(ctx.categories.filter(c => c.active !== false).map(c => c.id));
  const typed = unambiguousAmount(text);
  const out = {
    intent: String(p?.intent || 'chat'), reply: String(p?.reply || '').slice(0, 700), provider: p?.provider === 'deepseek' ? 'deepseek' : 'rules',
    note: String(p?.note || '').slice(0, 400), steps: Array.isArray(p?.steps) ? p.steps.map(String).slice(0, 8) : [],
    questions: Array.isArray(p?.questions) ? p.questions.map(String).slice(0, 3) : [],
    images: (Array.isArray(p?.images) ? p.images : []).filter(i => i && Number.isInteger(i.index) && i.index >= 0 && i.index < 5).map(i => ({ index: i.index, kind: ['invoice', 'slip'].includes(i.kind) ? i.kind : 'other', amount: num(i.amount_rial), date: parseJ(i.date), vendor: i.vendor ? String(i.vendor).slice(0, 80) : '', invoiceNo: i.invoiceNo ? String(i.invoiceNo).slice(0, 40) : '' })),
    range: p?.range && parseJ(p.range.from) && parseJ(p.range.to) ? { from: parseJ(p.range.from), to: parseJ(p.range.to) } : null,
    charge: p?.charge ? { amount: num(p.charge.amount_rial), custodian: p.charge.custodian ? String(p.charge.custodian) : '', draftId: typeof p.charge.draftId === 'string' ? p.charge.draftId.slice(0, 100) : null } : null,
    actions: (Array.isArray(p?.actions) ? p.actions : []).filter(a => a && ['update_expense', 'delete_expense'].includes(a.action) && typeof a.expenseId === 'string' && typeof a.expectedUpdated === 'string').slice(0, 3).map(a => ({
      action: a.action, expenseId: a.expenseId, expectedUpdated: a.expectedUpdated, reason: String(a.reason || '').slice(0, 200),
      changes: Object.fromEntries(Object.entries(a.changes || {}).filter(([k]) => ['amount', 'date', 'description', 'categoryId', 'method', 'paymentSource', 'vendor', 'invoiceNo'].includes(k))),
    })),
  };
  const list = Array.isArray(p?.expenses) ? p.expenses : [];
  out.expenses = list.slice(0, 6).map(e => {
    const imgs = Array.isArray(e.images) ? e.images.filter(n => Number.isInteger(n) && n >= 0 && n < 5) : [];
    const amount = num(e.amount_rial), source = list.length === 1 && typed && amount === typed ? 'typed' : 'ai';
    const docAmounts = out.images.filter(i => imgs.includes(i.index) && i.amount).map(i => i.amount);
    return {
      draftId: typeof e.draftId === 'string' ? e.draftId.slice(0, 100) : null,
      amount, amountSource: source, date: parseJ(e.date) || null, description: String(e.description || '').slice(0, 200),
      method: ['cash', 'card', 'transfer'].includes(e.method) ? e.method : '', categoryId: ids.has(e.categoryId) ? e.categoryId : '',
      paymentSource: e.paymentSource === 'personal' ? 'personal' : 'petty_cash',
      confidence: Math.max(0, Math.min(1, Number(e.confidence) || 0)), vendor: e.vendor ? String(e.vendor).slice(0, 80) : '',
      invoiceNo: e.invoiceNo ? String(e.invoiceNo).slice(0, 40) : '', images: imgs,
      amountMismatch: Boolean((list.length === 1 && typed && amount && typed !== amount) || (amount && docAmounts.some(n => n !== amount))),
    };
  });
  return out;
}

// Offline fallback: the rule-based parser. Same output shape.
const CHARGE_INTENT = /شارژ.*(کن|ثبت|واریز)|واریز.*تنخواه|بزن.*به حساب|بریز.*حساب|واریز.*حساب|حساب.*شارژ/;
const NUMBER_WORDS = new Set('صفر یک دو سه چهار پنج شش هفت هشت نه ده یازده دوازده سیزده چهارده پانزده شانزده هفده هجده نوزده بیست سی چهل پنجاه شصت هفتاد هشتاد نود صد دویست سیصد چهارصد پانصد ششصد هفتصد هشتصد نهصد هزار میلیون میلیارد'.split(' '));
const numericToken = t => NUMBER_WORDS.has(t) || /^\d+(?:\.\d+)?$/.test(t);
// Reuse only a pending charge and only an amount/unit answer; a new explicit command stays new.
function completeCharge(text, pending) {
  if (!pending?.draftId || typeof pending.text !== 'string' || CHARGE_INTENT.test(text)) return null;
  const words = text.replace(/[٬,،.!؟?]/g, ' ').trim().split(/\s+/).filter(Boolean);
  const fillers = new Set('و به مبلغ مبلغش همون همان یعنی بود هست است ریال تومان تومن'.split(' '));
  if (!words.length || words.some(t => !numericToken(t) && !fillers.has(t))) return null;
  const units = [...new Set(words.filter(t => /^(ریال|تومان|تومن)$/.test(t)).map(t => t === 'تومن' ? 'تومان' : t))];
  let amount = units.length === 1 ? unambiguousAmount(text) : null;
  const numeric = words.some(numericToken);
  if (!numeric && units.length === 1) {
    const sourceWords = normalizeDigits(pending.text).replace(/[٬,]/g, '').split(/\s+/);
    const phrases = []; let phrase = [];
    for (const word of [...sourceWords, 'END']) {
      if (numericToken(word) || (word === 'و' && phrase.length)) phrase.push(word);
      else if (phrase.length) { phrases.push(phrase.join(' ').replace(/\s+و$/, '')); phrase = []; }
    }
    if (phrases.length === 1) amount = unambiguousAmount(phrases[0] + ' ' + units[0]);
  }
  return { intent: 'charge', reply: '', provider: 'rules', expenses: [], actions: [], images: [], range: null,
    charge: { draftId: pending.draftId, custodian: pending.custodian || '', amount },
    questions: amount ? [] : ['مبلغ و واحد دقیق این شارژ را یکجا بگویید؛ مثلاً ۵۰ میلیون تومان. هنوز چیزی ثبت نشده است.'] };
}
export function localThink(text, ctx) {
  const s = normalizeDigits(text).replace(/‌/g, ' ');
  const chargeFollowup = completeCharge(s, ctx.pendingCharge);
  if (chargeFollowup) return chargeFollowup;
  if (/حذف|پاک کن|ویرایش|اصلاح.*هزینه|تغییر.*مبلغ/.test(s)) return { intent: 'help', reply: 'برای تغییر یا حذف، هزینه را از فهرست هزینه‌ها باز کنید. دستیار هوشمند باید متصل باشد تا از همین گفتگو پیشنهاد تغییر بدهد.', questions: [], images: [], actions: [], range: null, charge: null, expenses: [], provider: 'rules' };
  const intent = /سپیدار|سند|کارتابل|بررسی روکش|تایید روکش|تأیید روکش/.test(s) ? 'review'
    : /قانون|تنظیمات|سقف تنخواه|کدینگ|سرفصل/.test(s) ? 'settings'
    : /بایگانی|آرشیو|روکش.*قبل/.test(s) ? 'archive'
    : CHARGE_INTENT.test(s) ? 'charge'
    : /روکش|ببند|تسویه/.test(s) ? 'cover'
    : /مانده|موجودی|چقدر.*(مونده|مانده)/.test(s) ? 'balance'
    : /مشکل|ناقص|مدرک|پیگیری/.test(s) ? 'issues'
    : parseAmount(s) || /خرید|پرداخت|هزینه|بابت|گرفتم|کارت کشیدم/.test(s) ? 'expense' : 'help';
  const out = { intent, reply: '', questions: [], images: [], actions: [], range: null, charge: null, expenses: [], provider: 'rules' };
  const dates = [...s.matchAll(/1[34]\d{2}[/-]\d{1,2}[/-]\d{1,2}/g)].map(m => parseJ(m[0])).filter(Boolean);
  if (intent === 'cover' && dates.length === 2) out.range = { from: dates[0], to: dates[1] };
  if (intent === 'charge') {
    out.charge = { amount: unambiguousAmount(s), custodian: '' };
    if (!out.charge.amount) out.questions.push('مبلغ شارژ ریال است یا تومان؟ مقدار و واحد دقیق را بگویید؛ هنوز چیزی ثبت نشده است.');
  }
  if (intent === 'expense') {
    const date = dates[0] || (/پریروز/.test(s) ? addDaysJ(ctx.today, -2) : /دیروز/.test(s) ? addDaysJ(ctx.today, -1) : ctx.today);
    const method = /کارت به کارت|واریز|انتقال/.test(s) ? 'transfer' : /کارت|پوز|کارتخوان/.test(s) ? 'card' : /نقد/.test(s) ? 'cash' : '';
    const description = s.replace(/(?<=^|\s)(\d[\d.,٬]*|یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|بیست|سی|چهل|پنجاه|شصت|هفتاد|هشتاد|نود|صد|دویست|سیصد|چهارصد|پانصد|ششصد|هفتصد|هشتصد|نهصد|هزار|میلیون|میلیارد)(?=\s|$)(\s+و)?/g, ' ')
      .replace(/تومان|تومن|ریال|کارت به کارت|کارت کشیدم|کارتخوان|نقدی|امروز|دیروز|پریروز|خریدم|دادم|پرداخت کردم|بابت|برای|1[34]\d{2}[/-]\d{1,2}[/-]\d{1,2}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'هزینه';
    // Categorise on the cleaned description so payment words ("کارت") don't match headings.
    let best = null, score = 0;
    const words = description.split(' ');
    for (const c of ctx.categories.filter(c => c.active !== false)) for (const k of (c.keywords || '').split(/\s+/).filter(Boolean)) if ((words.includes(k) || (k.length > 3 && description.includes(k))) && k.length > score) { best = c; score = k.length; }
    out.expenses = [{ amount: unambiguousAmount(s), amountSource: 'typed', date, description, method, paymentSource: /جیب|حساب شخصی|کارت خودم|پول خودم/.test(s) ? 'personal' : 'petty_cash', categoryId: best?.id || '', confidence: best ? 0.7 : 0.3, vendor: '', invoiceNo: '', images: [] }];
    if (!out.expenses[0].amount) out.questions.push('مبلغ دقیق و واحد آن را بگویید؛ مثلاً ۵۰ هزار تومان.');
  }
  return out;
}
