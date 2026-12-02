import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime } from './gas-mock.mjs';
import { localThink, sanitize, unambiguousAmount } from '../web/agent.js';

const ok = r => { assert.equal(r.ok, true, r.error); return r.data; };
const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
const complete = plan => ({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(plan) } }] });
const tool = (name, args, id = 'call1') => ({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null,
  tool_calls: [{ type: 'function', id, function: { name, arguments: JSON.stringify(args) } }] } }] });
function boot(ai) {
  const rt = createRuntime({ ai }); rt.setup();
  const login = user => {
    const pass = rt.sheetRows('رمزهای اولیه').find(r => r[0] === user)[3];
    const token = ok(rt.api('login', { username: user, password: pass })).token;
    ok(rt.api('changePassword', { old: pass, new: user + '-strong123' }, token));
    return token;
  };
  const admin = login('admin'), cust = login('yousefi'), acc = login('bagherzadeh');
  const state = ok(rt.api('state', {}, acc));
  ok(rt.api('saveSettings', { settings: state.settings, categories: state.categories, confirm: true }, acc));
  return { rt, admin, cust, acc, login, today: state.today };
}
function expense(b, extra = {}) {
  return ok(b.rt.api('saveExpense', { draft: { amount: 800000, date: b.today, description: 'نان', categoryId: 'food', method: 'cash', paymentSource: 'petty_cash', ...extra } }, b.cust));
}
function snapshot(rt, sheet) { return JSON.stringify(rt.sheetRows(sheet)); }

test('DeepSeek configuration is separate from connectivity and legacy Anthropic keys do not enable AI', () => {
  const b = boot();
  b.rt.props.set('ANTHROPIC_API_KEY', 'legacy-key');
  assert.equal(ok(b.rt.api('agent', { text: 'سلام' }, b.cust)).reason, 'no_key');
  assert.equal(b.rt.ctx.aiConfig_().configured, false);
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  assert.equal(b.rt.ctx.aiConfig_().configured, true);
  assert.equal(b.rt.ctx.aiConfig_().model, 'deepseek-flash');
  assert.equal(b.rt.fetches.length, 0, 'state/config must not imply a verified connection');
});

test('DeepSeek OpenAI tool loop reads authorized data and images without financial mutations', () => {
  const b = boot((body, n) => {
    assert.equal(body.model, 'deepseek-flash');
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.deepEqual(body.thinking, { type: 'disabled' });
    assert.ok(body.messages[0].content.includes('قوانین فعلی'));
    if (n === 1) {
      assert.ok(body.tools.some(t => t.function.name === 'find_custodian'));
      const image = body.messages[1].content.find(c => c.type === 'image_url');
      assert.match(image.image_url.url, /^data:image\/png;base64,/);
      assert.ok(!body.tools.some(t => /delete|save|update|exec/.test(t.function.name)));
      return tool('find_custodian', { query: 'یوسفی' });
    }
    assert.equal(body.messages.at(-1).role, 'tool');
    assert.equal(body.messages.at(-1).tool_call_id, 'call1');
    assert.match(body.messages.at(-1).content, /10212/);
    return complete({ intent: 'charge', reply: 'پیشنهاد شارژ', charge: { amount_rial: 200000000, custodian: 'yousefi' } });
  });
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const img = ok(b.rt.api('upload', { name: 'receipt.png', type: 'image/png', data: png }, b.admin));
  const before = snapshot(b.rt, 'Charges');
  const p = ok(b.rt.api('agent', { text: 'یوسفی را شارژ کن', fileIds: [img.id] }, b.admin));
  assert.equal(p.provider, 'deepseek'); assert.equal(p.charge.custodian, 'yousefi');
  assert.deepEqual(p.steps, ['find_custodian']);
  assert.equal(b.rt.fetches[0].url, 'https://api.deepseek.com/chat/completions');
  assert.equal(b.rt.fetches[0].headers.Authorization, 'Bearer test-key');
  assert.equal(snapshot(b.rt, 'Charges'), before);
});

test('custodian tools reject cross-fund access, unknown functions and non-schema arguments', () => {
  const b = boot((body, n) => {
    assert.ok(!body.tools.some(t => t.function.name === 'list_funds'));
    if (n === 1) return tool('get_fund', { custodian: 'tati' });
    if (n === 2) { assert.ok(JSON.parse(body.messages.at(-1).content).error); return tool('deleteRow', { id: 'whatever' }, 'call2'); }
    if (n === 3) { assert.ok(JSON.parse(body.messages.at(-1).content).error); return tool('get_fund', { custodian: 'yousefi', arbitrary: 'x' }, 'call3'); }
    assert.ok(JSON.parse(body.messages.at(-1).content).error);
    return complete({ intent: 'chat', reply: 'در دسترس نیست' });
  });
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const p = ok(b.rt.api('agent', { text: 'تنخواه دیگران' }, b.cust));
  assert.equal(p.reply, 'در دسترس نیست');
  assert.ok(!JSON.stringify(b.rt.fetches).includes('فریبا'));
});

test('agent cannot send arbitrary Drive IDs or another custodian attachment to the provider', () => {
  const b = boot(() => complete({ intent: 'chat' })); b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const img = ok(b.rt.api('upload', { name: 'a.png', type: 'image/png', data: png }, b.cust));
  const other = b.login('tati');
  assert.equal(b.rt.api('agent', { text: 'بخوان', fileIds: [img.id] }, other).ok, false);
  assert.equal(b.rt.api('agent', { text: 'بخوان', fileIds: ['unregistered-drive-file'] }, b.admin).ok, false);
  assert.equal(b.rt.fetches.length, 0);
});

test('edit and delete plans require a read, valid permissions and editable source; proposing does not write', () => {
  let target;
  const b = boot((body, n) => n % 2 === 1 ? tool('get_expense', { id: target.id }) : complete({ intent: 'action', actions: [
    { action: 'update_expense', expenseId: target.id, expectedUpdated: 'made-up', reason: 'اصلاح درخواست کاربر', changes: { amount: 900000 } },
    { action: 'delete_expense', expenseId: target.id, reason: 'ثبت تکراری', changes: {} },
  ] }));
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key'); target = expense(b);
  const before = snapshot(b.rt, 'Expenses');
  const p = ok(b.rt.api('agent', { text: 'مبلغ هزینه را اصلاح کن' }, b.cust));
  assert.equal(p.intent, 'action'); assert.equal(p.actions.length, 2);
  assert.equal(p.actions[0].expectedUpdated, target.updated); assert.equal(p.actions[0].changes.amount, 900000);
  assert.equal(snapshot(b.rt, 'Expenses'), before);
  // Accountant can read, but cannot propose writes under the current role policy.
  const accountant = ok(b.rt.api('agent', { text: 'اصلاح کن', fund: 'yousefi' }, b.acc));
  assert.deepEqual(accountant.actions, []);
});

test('hallucinated IDs, forbidden edit fields, fractional amounts and locked records cannot become actions', () => {
  const b = boot(); const target = expense(b); const user = b.rt.ctx.userBy_('yousefi');
  const plan = actions => b.rt.ctx.validateAgentPlan_(user, { intent: 'action', actions }, [], [target.id]);
  for (const changes of [{ amount: 1.5 }, { status: 'approved' }, { custodian: 'tati' }, { amount: -1 }, { categoryId: 'inactive' }]) {
    assert.equal(plan([{ action: 'update_expense', expenseId: target.id, reason: 'اصلاح', changes }]).actions.length, 0);
  }
  assert.equal(plan([{ action: 'delete_expense', expenseId: 'fake', reason: 'تکراری' }]).actions.length, 0);
  assert.equal(plan([{ action: 'delete_expense', expenseId: target.id, reason: '' }]).actions.length, 0);
  assert.equal(b.rt.ctx.validateAgentPlan_(user, { actions: [{ action: 'delete_expense', expenseId: target.id, reason: 'تکراری' }] }, [], []).actions.length, 0);
  ok(b.rt.api('submitCover', { from: b.today, to: b.today }, b.cust));
  assert.equal(plan([{ action: 'delete_expense', expenseId: target.id, reason: 'تکراری' }]).actions.length, 0);
});

test('provider errors are sanitized, health is role-limited and key presence alone is not success', () => {
  const b = boot(() => ({ status: 401, json: { error: { message: 'do not echo test-key or request payload' } } }));
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const health = b.rt.ctx.aiHealth_(b.rt.ctx.userBy_('admin'));
  assert.equal(health.configured, true); assert.equal(health.tested, true); assert.equal(health.ok, false);
  assert.equal(health.reason, 'DEEPSEEK_HTTP_401'); assert.ok(!JSON.stringify(health).includes('test-key'));
  assert.throws(() => b.rt.ctx.aiHealth_(b.rt.ctx.userBy_('yousefi')), /دسترسی/);
  const out = b.rt.api('agent', { text: 'سلام' }, b.cust);
  assert.equal(out.ok, false); assert.equal(out.error, 'DEEPSEEK_HTTP_401');
});

test('daily request cap survives cache eviction, and malformed JSON has a bounded retry', () => {
  const b = boot((body, n) => n === 1 ? { choices: [{ finish_reason: 'stop', message: { content: '   ' } }] } : complete({ intent: 'chat', reply: 'سلام' }));
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key'); b.rt.props.set('AI_DAILY_LIMIT', '1');
  assert.equal(ok(b.rt.api('agent', { text: 'سلام' }, b.cust)).reply, 'سلام');
  assert.equal(b.rt.fetches.length, 2); b.rt.cache.clear();
  assert.equal(ok(b.rt.api('agent', { text: 'سلام' }, b.cust)).reason, 'limit');
  assert.equal(b.rt.fetches.length, 2);
});

test('PDF is explicitly an attachment; no pretend OCR or unsupported vision call', () => {
  const b = boot(body => { assert.ok(!JSON.stringify(body).includes('data:application/pdf')); return complete({ intent: 'chat', reply: 'جزئیات را وارد کنید' }); });
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const pdf = ok(b.rt.api('upload', { name: 'receipt.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.7').toString('base64') }, b.cust));
  const p = ok(b.rt.api('agent', { text: 'این فاکتور', fileIds: [pdf.id] }, b.cust));
  assert.match(p.note, /PDF/); assert.deepEqual(p.images, []);
  b.rt.props.set('DEEPSEEK_MODEL', 'deepseek-v4-pro');
  const img = ok(b.rt.api('upload', { name: 'r.png', type: 'image/png', data: png }, b.cust));
  assert.match(b.rt.api('agent', { text: 'بخوان', fileIds: [img.id] }, b.cust).error, /تصویر/);
});

test('client keeps ambiguous money unknown, flags conflicts, and reports the actual provider', () => {
  const ctx = { today: '1405/09/11', categories: [{ id: 'food', active: true, keywords: 'نان' }, { id: 'hidden', active: false, keywords: 'خرید' }] };
  assert.equal(unambiguousAmount('۵۰ تومن نان'), null);
  assert.equal(unambiguousAmount('۵۰ هزار تومان نان'), 500000);
  assert.equal(localThink('۵۰ تومن نان خریدم', ctx).expenses[0].amount, null);
  assert.equal(localThink('از جیب خودم ۵۰ هزار تومان نان خریدم', ctx).expenses[0].paymentSource, 'personal');
  assert.deepEqual(localThink('هزینه را حذف کن', ctx).expenses, []);
  const p = sanitize({ provider: 'deepseek', intent: 'expense', expenses: [{ amount_rial: null, categoryId: 'hidden', images: [0, 1] }],
    images: [{ index: 0, amount_rial: 100 }, { index: 1, amount_rial: 200 }] }, '۵۰ تومن', ctx);
  assert.equal(p.expenses[0].amount, null, 'never choose largest receipt amount');
  assert.equal(p.expenses[0].categoryId, ''); assert.equal(p.provider, 'deepseek');
  const conflict = sanitize({ expenses: [{ amount_rial: 100000, images: [0] }], images: [{ index: 0, amount_rial: 200000 }] }, '۲۰ هزار تومان', ctx);
  assert.equal(conflict.expenses[0].amount, 100000, 'do not silently override model amount');
  assert.equal(conflict.expenses[0].amountMismatch, true);
  assert.equal(sanitize({ expenses: [{ amount_rial: 1.4 }] }, '', ctx).expenses[0].amount, null);
});

test('a confirmed AI delete proposal is rejected after the source expense changes', () => {
  let target;
  const b = boot((body, n) => n === 1 ? tool('get_expense', { id: target.id }) : complete({ intent: 'action', actions: [
    { action: 'delete_expense', expenseId: target.id, reason: 'ثبت تکراری', changes: {} },
  ] }));
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key'); target = expense(b);
  const proposal = ok(b.rt.api('agent', { text: 'این ثبت تکراری را حذف کن' }, b.cust)).actions[0];
  const changed = ok(b.rt.api('saveExpense', { draft: { ...target, amount: 900000, expectedUpdated: target.updated } }, b.cust));
  const stale = b.rt.api('deleteExpense', { id: proposal.expenseId, expectedUpdated: proposal.expectedUpdated, reason: proposal.reason }, b.cust);
  assert.equal(stale.ok, false); assert.match(stale.error, /تغییر/);
  const after = ok(b.rt.api('state', {}, b.cust)).expenses.find(e => e.id === target.id);
  assert.equal(after.amount, changed.amount); assert.equal(after.updated, changed.updated);
});

test('follow-up dialogue completes a known draft without losing known amounts or creating a record', () => {
  const b = boot(body => {
    const context = body.messages[1].content.at(-1).text;
    assert.match(context, /draft-001/); assert.ok(!context.includes('secret-in-extra-field'));
    return complete({ intent: 'expense', reply: 'روش پرداخت تکمیل شد', expenses: [{ draftId: 'draft-001', method: 'cash', amount_rial: null, date: null }] });
  });
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const drafts = [{ draftId: 'draft-001', amount_rial: 500000, date: b.today, description: 'نان جلسه', categoryId: 'food', paymentSource: 'personal', ignored: 'secret-in-extra-field' }];
  const before = snapshot(b.rt, 'Expenses');
  const p = ok(b.rt.api('agent', { text: 'نقدی بود', drafts }, b.cust));
  assert.equal(p.expenses[0].draftId, 'draft-001'); assert.equal(p.expenses[0].method, 'cash');
  assert.equal(p.expenses[0].amount_rial, 500000); assert.equal(p.expenses[0].description, 'نان جلسه');
  assert.equal(p.expenses[0].paymentSource, 'personal'); assert.equal(p.expenses[0].date, b.today);
  assert.equal(snapshot(b.rt, 'Expenses'), before);
  const shown = sanitize(p, 'نقدی بود', { categories: [{ id: 'food', active: true }] });
  assert.equal(shown.expenses[0].draftId, 'draft-001'); assert.equal(shown.expenses[0].amount, 500000);
});

test('hallucinated draft identifiers are rejected rather than becoming duplicate expense cards', () => {
  const b = boot(() => complete({ intent: 'expense', expenses: [{ draftId: 'unknown-draft', amount_rial: 100000, method: 'cash' }] }));
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const p = ok(b.rt.api('agent', { text: 'نقدی بود', drafts: [{ draftId: 'known-draft', amount_rial: 500000 }] }, b.cust));
  assert.deepEqual(p.expenses, []); assert.ok(p.questions.length);
});

test('spoken Persian charge instruction asks for missing rial/toman instead of creating an expense', () => {
  const ctx = { today: '1405/09/11', categories: [] };
  const p = localThink('50 میلیون بزن به حساب تنخواه آزمایشی لوفای', ctx);
  assert.equal(p.intent, 'charge'); assert.equal(p.charge.amount, null);
  assert.ok(p.questions.some(q => q.includes('ریال') && q.includes('تومان')));
  assert.deepEqual(p.expenses, []);
  const explicit = localThink('۵۰ میلیون تومان بزن به حساب تنخواه آزمایشی لوفای', ctx);
  assert.equal(explicit.intent, 'charge'); assert.equal(explicit.charge.amount, 500000000);
});

test('unit-only replies complete the pending charge, while missing units and new commands remain distinct', () => {
  const ctx = { today: '1405/09/11', categories: [], pendingCharge: { draftId: 'charge-001', custodian: 'yousefi', text: '50 میلیون بزن به حساب تنخواه آزمایشی لوفای' } };
  const toman = localThink('تومان', ctx);
  assert.equal(toman.intent, 'charge'); assert.equal(toman.charge.amount, 500000000);
  assert.equal(toman.charge.draftId, 'charge-001'); assert.equal(toman.charge.custodian, 'yousefi');
  assert.deepEqual(toman.expenses, []); assert.deepEqual(toman.actions, []);
  assert.equal(localThink('ریال بود', ctx).charge.amount, 50000000);
  assert.equal(localThink('۵۰ میلیون تومان', ctx).charge.draftId, 'charge-001');
  const unknown = localThink('50 میلیون', ctx); assert.equal(unknown.charge.amount, null); assert.ok(unknown.questions.length);
  const newCommand = localThink('۲۰ میلیون تومان بزن به حساب تنخواه', ctx);
  assert.equal(newCommand.charge.amount, 200000000); assert.equal(newCommand.charge.draftId, undefined);
  const unclearSource = localThink('تومان', { ...ctx, pendingCharge: { ...ctx.pendingCharge, text: '50 میلیون برای حساب 10212 بزن' } });
  assert.equal(unclearSource.charge.amount, null, 'two numeric references do not license a guessed amount');
});

test('DeepSeek charge follow-up accepts only the provided pending draft id and remains a proposal', () => {
  let fake = false;
  const b = boot(body => {
    assert.match(body.messages[1].content.at(-1).text, /charge-001/);
    return complete({ intent: 'charge', charge: { draftId: fake ? 'hallucinated' : 'charge-001', amount_rial: 500000000 } });
  });
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const input = { text: 'تومان', pendingCharge: { draftId: 'charge-001', custodian: 'yousefi', text: '۵۰ میلیون بزن به حساب تنخواه یوسفی' } };
  const before = snapshot(b.rt, 'Charges');
  const p = ok(b.rt.api('agent', input, b.admin));
  assert.equal(p.charge.draftId, 'charge-001'); assert.equal(p.charge.custodian, 'yousefi');
  assert.equal(p.charge.amount_rial, 500000000); assert.equal(snapshot(b.rt, 'Charges'), before);
  fake = true;
  const invalid = ok(b.rt.api('agent', input, b.admin));
  assert.equal(invalid.intent, 'chat'); assert.equal(invalid.charge, null); assert.ok(invalid.questions.length);
  const retargeted = b.rt.ctx.validateAgentPlan_(b.rt.ctx.userBy_('admin'), { intent: 'charge', charge: { draftId: 'charge-001', custodian: 'tati', amount_rial: 500000000 } }, [], [], [], input.pendingCharge);
  assert.equal(retargeted.charge, null, 'a unit-only follow-up cannot silently retarget another custodian');
  assert.ok(retargeted.questions.length);
});
