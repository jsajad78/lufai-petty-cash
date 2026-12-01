/**
 * ایجنت تنخواه: Claude با ابزارهای فقط‌خواندنی وضعیت تنخواه را می‌پرسد، عکس فاکتور/فیش را می‌خواند
 * و یک «طرح» JSON برمی‌گرداند. هیچ ابزاری چیزی ثبت نمی‌کند؛ ثبت فقط با تأیید کاربر و از مسیر Rule Engine است.
 *
 * تنظیم: Apps Script ▸ Project Settings ▸ Script Properties
 *   ANTHROPIC_API_KEY  = کلید شما (الزامی برای دستیار هوشمند)
 *   ANTHROPIC_MODEL    = اختیاری؛ پیش‌فرض در DEFAULT_MODEL
 *   AI_DAILY_LIMIT     = اختیاری؛ سقف درخواست روزانهٔ هر کاربر (پیش‌فرض ۲۰۰)
 */
var DEFAULT_MODEL = 'claude-sonnet-5-5';
var CAPS_FA = {
  owner: 'مدیر: همه کارها (ثبت هزینه برای هر تنخواه، شارژ، بررسی روکش، قوانین، اعضا).',
  accountant: 'حسابدار: همهٔ تنخواه‌ها، ثبت شارژ، بررسی و تأیید روکش، سند سپیدار، قوانین. ثبت هزینه ندارد.',
  custodian: 'تنخواه‌دار: فقط تنخواه خودش؛ ثبت هزینه با عکس فاکتور و فیش، مانده، ساخت و ارسال روکش.',
};

function agentTools_(u) {
  var tools = [
    { name: 'get_fund', description: 'Balance and open items of one petty-cash fund. Returns balance, charged, pending, approved (rial) and open expenses.',
      input_schema: { type: 'object', properties: { custodian: { type: 'string', description: 'username; omit for the current user' } } } },
    { name: 'get_rules', description: 'Company petty-cash rules (rial) and the allowed expense headings with ids, codes and keywords.', input_schema: { type: 'object', properties: {} } },
  ];
  if (can_(u, 'allFunds')) tools.push(
    { name: 'find_custodian', description: 'Find custodians by part of their Persian name or detail code. Returns username, name, detailCode, balance.',
      input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'list_funds', description: 'All custodians with balance and counts of open/submitted items.', input_schema: { type: 'object', properties: {} } },
    { name: 'pending_covers', description: 'Covers waiting for accountant review.', input_schema: { type: 'object', properties: {} } });
  return tools;
}
function fundSummary_(fid) {
  var f = fundRows_(fid), b = fundBalance(f.charges, f.expenses), m = userBy_(fid);
  return { username: fid, name: m ? m.name : fid, detailCode: m ? m.detailCode : '', balance: b.balance, charged: b.charged, pending: b.pending, approved: b.approved,
    openExpenses: f.expenses.filter(function (e) { return ['needs_docs', 'ready', 'returned'].indexOf(e.status) >= 0; }).slice(0, 30)
      .map(function (e) { return { date: e.date, amount: e.amount, description: e.description, status: e.status, categoryId: e.categoryId }; }) };
}
function runTool_(u, name, input) {
  input = input || {};
  if (name === 'get_rules') { var s = settings_(); return { ceiling: s.ceiling, noInvoiceLimit: s.noInvoiceLimit, slipRequired: s.slipRequired, rulesConfirmed: s.rulesConfirmed,
    headings: categories_().filter(function (c) { return c.active; }).map(function (c) { return { id: c.id, name: c.name, code: c.code, exempt: c.exempt, keywords: c.keywords }; }) }; }
  if (name === 'get_fund') return fundSummary_(fundOf_(u, input.custodian || (u.role === 'custodian' ? u.username : '')));
  if (!can_(u, 'allFunds')) throw new Error('not allowed');
  var custodians = rows_('Users').filter(function (m) { return m.role === 'custodian' && m.active; });
  if (name === 'find_custodian') { var q = String(input.query || '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
    return custodians.filter(function (m) { return (m.name + ' ' + m.detailCode + ' ' + m.username).indexOf(q) >= 0 || q.split(/\s+/).every(function (w) { return (m.name + m.detailCode).indexOf(w) >= 0; }); })
      .slice(0, 8).map(function (m) { var x = fundSummary_(m.username); delete x.openExpenses; return x; }); }
  if (name === 'list_funds') return custodians.map(function (m) { var x = fundSummary_(m.username); x.open = x.openExpenses.length; delete x.openExpenses; return x; });
  if (name === 'pending_covers') return rows_('Covers').filter(function (c) { return c.status === 'submitted'; }).map(function (c) { return { no: c.no, custodian: c.custodian, total: c.total, from: c.from, to: c.to }; });
  throw new Error('unknown tool');
}

function agentSystem_(u, fund) {
  var s = settings_();
  return 'تو «دستیار تنخواه لوفای» هستی؛ ایجنت حسابداری فارسی برای تنخواه‌گردان شرکت ' + s.company + '.\n' +
    'کاربر: ' + u.name + ' — ' + CAPS_FA[u.role] + '\nامروز (شمسی): ' + todayJ() + '. تنخواه انتخاب‌شده در صفحه: ' + (fund || '-') + '.\n' +
    'همهٔ مبالغ ریال است. سقف تنخواه ' + s.ceiling + ' ریال؛ تا ' + s.noInvoiceLimit + ' ریال بدون فاکتور؛ بالاتر فاکتور اجباری و برای پرداخت غیرنقدی فیش هم لازم؛ دسته‌های معاف بدون مدرک.\n' +
    'برای دانستن مانده، سرفصل‌ها یا پیدا کردن تنخواه‌دار از ابزارها استفاده کن. تو هیچ چیزی ثبت نمی‌کنی؛ فقط پیش‌نویس می‌دهی و کاربر تأیید می‌کند. حساب و سند با سیستم است.\n' +
    'اگر تصویر هست: هر تصویر را فاکتور (invoice)، فیش/رسید پرداخت یا کارتخوان (slip) یا سایر تشخیص بده؛ مبلغ نهایی، تاریخ، فروشنده و شماره را بخوان. رسید کارتخوان و فیش بانکی معمولاً ریال است؛ اگر روی سند تومان است ×۱۰.\n' +
    'قواعد: مبلغ را حدس نزن؛ اگر واحد گفته نشده و سندی نیست null بگذار و بپرس. تومان×۱۰=ریال. «X تومن» محاوره‌ای با X کوچک مبهم است (هزار یا میلیون): null و سؤال. امروز/دیروز/پریروز را به شمسی تبدیل کن. چند هزینه = چند آیتم. کارت کشیدم/کارتخوان=card، کارت به کارت/واریز=transfer، نقدی=cash.\n' +
    'پاسخ نهایی فقط یک JSON (بدون متن اضافه):\n' +
    '{"intent":"expense|balance|cover|charge|review|issues|archive|settings|members|help|chat","reply":"پاسخ کوتاه فارسی با مبالغ ریالی",' +
    '"expenses":[{"amount_rial":number|null,"date":"YYYY/MM/DD|null","description":"","method":"cash|card|transfer|null","categoryId":"id|null","confidence":0..1,"vendor":null,"invoiceNo":null,"images":[index]}],' +
    '"images":[{"index":0,"kind":"invoice|slip|other","amount_rial":null,"date":null,"vendor":null,"invoiceNo":null}],' +
    '"range":{"from":"YYYY/MM/DD","to":"YYYY/MM/DD"}|null,"charge":{"amount_rial":number|null,"custodian":"username یا نام"}|null,"questions":[]}';
}

function callClaude_(body) {
  var props = PropertiesService.getScriptProperties();
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': props.getProperty('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify(body),
  });
  var code = res.getResponseCode(), json = {};
  try { json = JSON.parse(res.getContentText()); } catch (e) { }
  if (code !== 200) throw new Error('AI_HTTP_' + code + (json.error ? ': ' + json.error.message : ''));
  return json;
}

function parsePlan_(text) {
  text = String(text || '').trim();
  try { return JSON.parse(text); } catch (e) { }
  var fence = text.match(/```(?:json)?\s*([\s\S]*?)```/); if (fence) { try { return JSON.parse(fence[1]); } catch (e) { } }
  var a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(text.slice(a, b + 1)); } catch (e) { } }
  return { intent: 'chat', reply: text.slice(0, 400) };
}

function agent_(u, p) {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ANTHROPIC_API_KEY')) return { fallback: true, reason: 'no_key' };
  var cache = CacheService.getScriptCache(), dayKey = 'ai:' + u.username + ':' + todayJ();
  var used = Number(cache.get(dayKey) || 0), limit = Number(props.getProperty('AI_DAILY_LIMIT') || 200);
  if (used >= limit) return { fallback: true, reason: 'limit' };
  cache.put(dayKey, String(used + 1), 21600);

  var content = [];
  (p.fileIds || []).slice(0, 5).forEach(function (id) {
    if (!canSeeFile_(u, id)) return;
    var blob = DriveApp.getFileById(id).getBlob(), type = blob.getContentType();
    if (/^image\/(jpeg|png|webp|gif)$/.test(type)) content.push({ type: 'image', source: { type: 'base64', media_type: type, data: Utilities.base64Encode(blob.getBytes()) } });
  });
  var history = String(p.history || '').slice(-1500);
  content.push({ type: 'text', text: (history ? 'گفتگوی اخیر:\n' + history + '\n\n' : '') + (content.length ? content.length + ' تصویر پیوست است (index از 0).\n' : '') + 'پیام کاربر: «' + String(p.text || '(فقط تصویر)').slice(0, 2000) + '»' });

  var messages = [{ role: 'user', content: content }], tools = agentTools_(u), system = agentSystem_(u, p.fund);
  var model = props.getProperty('ANTHROPIC_MODEL') || DEFAULT_MODEL, steps = [];
  for (var round = 0; round < 5; round++) {
    var res = callClaude_({ model: model, max_tokens: 1500, system: system, tools: tools, messages: messages });
    messages.push({ role: 'assistant', content: res.content });
    var calls = (res.content || []).filter(function (b) { return b.type === 'tool_use'; });
    if (res.stop_reason !== 'tool_use' || !calls.length) {
      var text = (res.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('\n');
      var plan = parsePlan_(text); plan.steps = steps; return plan;
    }
    messages.push({ role: 'user', content: calls.map(function (c) {
      var out; try { out = JSON.stringify(runTool_(u, c.name, c.input)); } catch (e) { out = 'Error: ' + e.message; }
      steps.push(c.name);
      return { type: 'tool_result', tool_use_id: c.id, content: out.slice(0, 20000) };
    }) });
  }
  return { intent: 'chat', reply: 'پاسخ کامل نشد؛ دوباره کوتاه‌تر بپرسید.', steps: steps };
}
