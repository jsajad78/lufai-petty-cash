// The petty-cash agent. Claude reads the message and the photos and proposes a plan
// as JSON; code validates every field against the Rule Engine; the person confirms.
import { parseAmount, normalizeDigits, isInt } from './rules.js';
import { parseJ, addDaysJ } from './jalali.js';

import { call, state } from './store.js';

export const aiReady = () => Boolean(state.ai);

// The server runs the agent (Claude + read-only tools, Agent.gs). If the key is missing,
// the daily limit is reached or the call fails, the rule-based parser below answers instead.
export async function think({ text, fileIds = [], ctx, history = '', fund = '' }) {
  if (state.ai) {
    try {
      const plan = await call('agent', { text, fileIds, history, fund });
      if (!plan?.fallback) return sanitize(plan, text, ctx);
      const local = localThink(text, ctx);
      local.note = plan.reason === 'limit' ? 'سقف روزانهٔ دستیار هوشمند پر شده؛ با موتور قاعده پاسخ دادم.' : 'دستیار هوشمند تنظیم نشده؛ با موتور قاعده پاسخ دادم.';
      return local;
    } catch (e) {
      const local = localThink(text, ctx);
      local.note = 'دستیار هوشمند در دسترس نبود؛ با موتور قاعده پاسخ دادم.';
      return local;
    }
  }
  return localThink(text, ctx);
}

const num = v => { const n = Math.round(Number(normalizeDigits(v))); return isInt(n) ? n : null; };
// Never trust model output blindly: coerce types and cross-check the amount the person typed.
function sanitize(p, text, ctx) {
  const ids = new Set(ctx.categories.map(c => c.id));
  const typed = parseAmount(text);
  const out = {
    intent: String(p?.intent || 'chat'), reply: String(p?.reply || '').slice(0, 400),
    questions: Array.isArray(p?.questions) ? p.questions.map(String).slice(0, 3) : [],
    images: (Array.isArray(p?.images) ? p.images : []).map(i => ({ index: Number(i.index) || 0, kind: ['invoice', 'slip'].includes(i.kind) ? i.kind : 'other', amount: num(i.amount_rial), date: parseJ(i.date), vendor: i.vendor ? String(i.vendor).slice(0, 80) : '', invoiceNo: i.invoiceNo ? String(i.invoiceNo).slice(0, 40) : '' })),
    range: p?.range && parseJ(p.range.from) && parseJ(p.range.to) ? { from: parseJ(p.range.from), to: parseJ(p.range.to) } : null,
    charge: p?.charge ? { amount: num(p.charge.amount_rial), custodian: p.charge.custodian ? String(p.charge.custodian) : '' } : null,
  };
  const list = Array.isArray(p?.expenses) ? p.expenses : [];
  out.expenses = list.slice(0, 6).map(e => {
    const imgs = Array.isArray(e.images) ? e.images.map(Number).filter(n => n >= 0) : [];
    let amount = num(e.amount_rial), source = 'ai';
    if (list.length === 1 && typed && amount !== typed) { amount = typed; source = 'typed'; }
    const docAmounts = out.images.filter(i => imgs.includes(i.index) && i.amount).map(i => i.amount);
    if (!amount && docAmounts.length) { amount = Math.max(...docAmounts); source = 'document'; }
    return {
      amount, amountSource: source, date: parseJ(e.date) || null, description: String(e.description || '').slice(0, 200),
      method: ['cash', 'card', 'transfer'].includes(e.method) ? e.method : '', categoryId: ids.has(e.categoryId) ? e.categoryId : '',
      confidence: Math.max(0, Math.min(1, Number(e.confidence) || 0)), vendor: e.vendor ? String(e.vendor).slice(0, 80) : '',
      invoiceNo: e.invoiceNo ? String(e.invoiceNo).slice(0, 40) : '', images: imgs,
      amountMismatch: Boolean(amount && docAmounts.length && !docAmounts.includes(amount)),
    };
  });
  if (out.intent === 'expense' && !out.expenses.length && out.images.length) out.expenses = [{ amount: out.images.find(i => i.amount)?.amount || null, amountSource: 'document', date: out.images.find(i => i.date)?.date || null, description: out.images[0].vendor || '', method: '', categoryId: '', confidence: 0, images: out.images.map(i => i.index) }];
  return out;
}

// Offline fallback: the rule-based parser. Same output shape.
export function localThink(text, ctx) {
  const s = normalizeDigits(text).replace(/‌/g, ' ');
  const intent = /سپیدار|سند|کارتابل|بررسی روکش|تایید روکش|تأیید روکش/.test(s) ? 'review'
    : /قانون|تنظیمات|سقف تنخواه|کدینگ|سرفصل/.test(s) ? 'settings'
    : /بایگانی|آرشیو|روکش.*قبل/.test(s) ? 'archive'
    : /شارژ.*(کن|ثبت|واریز)|واریز.*تنخواه/.test(s) ? 'charge'
    : /روکش|ببند|تسویه/.test(s) ? 'cover'
    : /مانده|موجودی|چقدر.*(مونده|مانده)/.test(s) ? 'balance'
    : /مشکل|ناقص|مدرک|پیگیری/.test(s) ? 'issues'
    : parseAmount(s) || /خرید|پرداخت|هزینه|بابت|گرفتم|کارت کشیدم/.test(s) ? 'expense' : 'help';
  const out = { intent, reply: '', questions: [], images: [], range: null, charge: null, expenses: [] };
  const dates = [...s.matchAll(/1[34]\d{2}[/-]\d{1,2}[/-]\d{1,2}/g)].map(m => parseJ(m[0])).filter(Boolean);
  if (intent === 'cover' && dates.length === 2) out.range = { from: dates[0], to: dates[1] };
  if (intent === 'charge') out.charge = { amount: parseAmount(s), custodian: '' };
  if (intent === 'expense') {
    const date = dates[0] || (/پریروز/.test(s) ? addDaysJ(ctx.today, -2) : /دیروز/.test(s) ? addDaysJ(ctx.today, -1) : ctx.today);
    const method = /کارت به کارت|واریز|انتقال/.test(s) ? 'transfer' : /کارت|پوز|کارتخوان/.test(s) ? 'card' : /نقد/.test(s) ? 'cash' : '';
    const description = s.replace(/(?<=^|\s)(\d[\d.,٬]*|یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|بیست|سی|چهل|پنجاه|شصت|هفتاد|هشتاد|نود|صد|دویست|سیصد|چهارصد|پانصد|ششصد|هفتصد|هشتصد|نهصد|هزار|میلیون|میلیارد)(?=\s|$)(\s+و)?/g, ' ')
      .replace(/تومان|تومن|ریال|کارت به کارت|کارت کشیدم|کارتخوان|نقدی|امروز|دیروز|پریروز|خریدم|دادم|پرداخت کردم|بابت|برای|1[34]\d{2}[/-]\d{1,2}[/-]\d{1,2}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'هزینه';
    // Categorise on the cleaned description so payment words ("کارت") don't match headings.
    let best = null, score = 0;
    const words = description.split(' ');
    for (const c of ctx.categories) for (const k of (c.keywords || '').split(/\s+/).filter(Boolean)) if ((words.includes(k) || (k.length > 3 && description.includes(k))) && k.length > score) { best = c; score = k.length; }
    out.expenses = [{ amount: parseAmount(s), amountSource: 'typed', date, description, method, categoryId: best?.id || 'other', confidence: best ? 0.7 : 0.3, vendor: '', invoiceNo: '', images: [] }];
  }
  return out;
}
