// End-to-end tests of the Apps Script server (Code.gs, Agent.gs, Seed.gs, Rules.gs) on an in-memory runtime.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime } from './gas-mock.mjs';

const ok = r => { assert.equal(r.ok, true, r.error); return r.data; };
const fail = (r, re) => { assert.equal(r.ok, false, 'expected failure'); if (re) assert.match(r.error, re); };
const passOf = (rt, user) => rt.sheetRows('رمزهای اولیه').find(r => r[0] === user)[3];
const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');

function boot(opts) {
  const rt = createRuntime(opts);
  rt.setup();
  const login = (u, p) => ok(rt.api('login', { username: u, password: p })).token;
  // Admin and accountant replace their initial passwords; accountant activates the rules.
  let admin = login('admin', 'admin');
  fail(rt.api('recordCharge', { fund: 'yousefi', amount: 1 }, admin), /رمز/);
  ok(rt.api('changePassword', { old: 'admin', new: 'Adm1n-strong' }, admin));
  const accTemp = passOf(rt, 'bagherzadeh');
  let acc = login('bagherzadeh', accTemp);
  ok(rt.api('changePassword', { old: accTemp, new: 'Acc-pass-123' }, acc));
  const st = ok(rt.api('state', {}, acc));
  ok(rt.api('saveSettings', { settings: st.settings, categories: st.categories, confirm: true }, acc));
  const custTemp = passOf(rt, 'yousefi');
  let cust = login('yousefi', custTemp);
  ok(rt.api('changePassword', { old: custTemp, new: 'Yousefi-12345' }, cust));
  return { rt, admin, acc, cust, login };
}

test('setup seeds users, chart, categories and keeps codes as text', () => {
  const rt = createRuntime(); rt.setup();
  const users = rt.sheetRows('Users').slice(1).map(r => r[0]);
  assert.deepEqual(users.slice(0, 2), ['admin', 'bagherzadeh']);
  assert.equal(users.length, 10);
  assert.ok(rt.sheetRows('Accounts').some(r => r[0] === '121503'));
  assert.ok(rt.sheetRows('Categories').some(r => r[0] === 'fuel' && r[2] === '611203' && r[4] === 'TRUE'));
  assert.equal(rt.setup(), 0, 'setup is idempotent');
  const pw = passOf(rt, 'yousefi'); assert.equal(pw.length, 10);
  assert.ok(!rt.sheetRows('Users').some(r => r.includes(pw)), 'only hashes are stored');
});

test('login: wrong password, lockout, mustChange gate, session', () => {
  const rt = createRuntime(); rt.setup();
  fail(rt.api('login', { username: 'admin', password: 'x' }), /اشتباه/);
  fail(rt.api('state', {}, 'bogus'));
  assert.equal(rt.api('state', {}, 'bogus').auth, true);
  for (let i = 0; i < 6; i++) rt.api('login', { username: 'tati', password: 'nope' });
  fail(rt.api('login', { username: 'tati', password: passOf(rt, 'tati') }), /دقیقه/);
  const t = ok(rt.api('login', { username: 'ADMIN ', password: 'admin' })).token;
  assert.equal(ok(rt.api('state', {}, t)).me.mustChange, true);
  fail(rt.api('changePassword', { old: 'admin', new: 'short' }, t), /۸/);
  ok(rt.api('logout', {}, t));
  fail(rt.api('state', {}, t));
});

test('rules not confirmed blocks expenses', () => {
  const rt = createRuntime(); rt.setup();
  const temp = passOf(rt, 'yousefi');
  const t = ok(rt.api('login', { username: 'yousefi', password: temp })).token;
  ok(rt.api('changePassword', { old: temp, new: 'Yousefi-12345' }, t));
  fail(rt.api('saveExpense', { draft: { amount: 800000, date: '1405/09/10', description: 'نان', categoryId: 'food', method: 'cash' } }, t), /قوانین/);
});

test('full cycle: charge → expenses with rules → cover → review → balanced Sepidar voucher', () => {
  const { rt, acc, cust } = boot();
  // custodian cannot charge or see other funds
  fail(rt.api('recordCharge', { fund: 'yousefi', amount: 1000 }, cust), /دسترسی/);
  fail(rt.api('saveExpense', { fund: 'tati', draft: {} }, cust), /خودتان/);
  // ceiling is enforced on charges
  fail(rt.api('recordCharge', { fund: 'yousefi', amount: 600_000_000 }, acc), /سقف/);
  ok(rt.api('recordCharge', { fund: 'yousefi', amount: 200_000_000, reference: '123' }, acc));
  const today = ok(rt.api('state', {}, cust)).today;
  // exempt category: no documents needed
  const bread = ok(rt.api('saveExpense', { draft: { amount: 800_000, date: today, description: 'نان', categoryId: 'food', method: 'cash' } }, cust));
  assert.equal(bread.status, 'ready');
  // above the no-invoice limit with card: invoice + slip required
  const courier = ok(rt.api('saveExpense', { draft: { amount: 3_000_000, date: today, description: 'پیک', categoryId: 'post', method: 'transfer' } }, cust));
  assert.equal(courier.status, 'needs_docs');
  // future date is blocked
  fail(rt.api('saveExpense', { draft: { amount: 1000, date: '1499/01/01', description: 'x', categoryId: 'food', method: 'cash' } }, cust), /آینده/);
  // attach docs → ready
  const inv = ok(rt.api('upload', { name: 'inv.png', type: 'image/png', data: png }, cust));
  const slip = ok(rt.api('upload', { name: 'slip.png', type: 'image/png', data: png }, cust));
  fail(rt.api('upload', { name: 'x.exe', type: 'application/x-msdownload', data: png }, cust), /عکس/);
  const fixed = ok(rt.api('saveExpense', { draft: { ...courier, invoices: [{ id: inv.id }], slips: [{ id: slip.id }] } }, cust));
  assert.equal(fixed.status, 'ready');
  fail(rt.api('saveExpense', { draft: { ...courier, invoices: [{ id: 'not-mine' }] } }, cust), /پیوست/);
  // cover
  const cover = ok(rt.api('submitCover', { from: today.slice(0, 8) + '01', to: today }, cust));
  assert.equal(cover.total, 3_800_000); assert.equal(cover.items.length, 2); assert.equal(cover.no, '10212-1');
  fail(rt.api('decideCover', { id: cover.id, outcome: 'approve' }, cust), /دسترسی/);
  // reject one item without reason → refused; with reason → voucher excludes it
  fail(rt.api('decideCover', { id: cover.id, outcome: 'approve', decisions: { [bread.id]: { status: 'rejected' } } }, acc), /دلیل/);
  const done = ok(rt.api('decideCover', { id: cover.id, outcome: 'approve', decisions: { [bread.id]: { status: 'rejected', reason: 'تکراری' } } }, acc));
  assert.equal(done.status, 'approved');
  const v = done.voucher;
  assert.equal(v.total, 3_000_000); assert.equal(v.rejected, 800_000);
  assert.equal(v.lines.reduce((s, l) => s + l.debit, 0), v.lines.reduce((s, l) => s + l.credit, 0));
  const credit = v.lines.find(l => l.credit); assert.equal(credit.code, '121503'); assert.equal(credit.detail, '10212');
  assert.ok(v.lines.find(l => l.debit && l.code === '611206'));
  ok(rt.api('setVoucherNo', { id: cover.id, no: '4521' }, acc));
  // balances: rejected item no longer consumes the fund
  const s = ok(rt.api('state', {}, cust));
  assert.equal(s.expenses.find(e => e.id === bread.id).status, 'rejected');
  assert.equal(s.covers[0].voucher.no, '4521');
  assert.ok(s.members.length === 1 && s.coa.length === 0, 'custodian sees only self and no chart');
  // file access: custodian can read own file, other custodian cannot
  ok(rt.api('getFile', { id: inv.id }, cust));
});

test('isolation: a custodian never sees another fund', () => {
  const { rt, acc, cust, login } = boot();
  ok(rt.api('recordCharge', { fund: 'tati', amount: 10_000_000 }, acc));
  const temp = passOf(rt, 'tati'); const tati = login('tati', temp);
  ok(rt.api('changePassword', { old: temp, new: 'Tati-123456' }, tati));
  const inv = ok(rt.api('upload', { name: 'a.png', type: 'image/png', data: png }, cust));
  fail(rt.api('getFile', { id: inv.id }, tati), /دسترسی/);
  assert.equal(ok(rt.api('state', {}, cust)).charges.length, 0);
  assert.equal(ok(rt.api('state', {}, tati)).charges.length, 1);
  assert.equal(ok(rt.api('state', {}, acc)).members.length, 10);
});

test('owner manages members; temp passwords; deactivation ends sessions', () => {
  const { rt, admin, acc, cust } = boot();
  fail(rt.api('saveMember', { username: 'newone', name: 'x', role: 'custodian' }, acc), /دسترسی/);
  const r = ok(rt.api('saveMember', { username: 'newone', name: 'تست', role: 'custodian', detailCode: '10441' }, admin));
  assert.equal(r.tempPassword.length, 10);
  fail(rt.api('saveMember', { username: 'admin', name: 'x', role: 'accountant' }, admin), /مدیر/);
  fail(rt.api('saveMember', { username: 'بد', name: 'x' }, admin), /انگلیسی/);
  ok(rt.api('saveMember', { username: 'yousefi', name: 'یوسفی معصومه', role: 'custodian', detailCode: '10212', active: false }, admin));
  assert.equal(rt.api('state', {}, cust).auth, true);
});

test('agent: tool loop with read-only tools, images, JSON plan; no key → fallback', () => {
  const noKey = boot();
  assert.equal(ok(noKey.rt.api('agent', { text: 'سلام' }, noKey.cust)).fallback, true);

  const claude = (body, n) => {
    if (n === 1) {
      assert.ok(body.tools.some(t => t.name === 'find_custodian'), 'finance tools offered');
      assert.equal(body.messages[0].content[0].type, 'image');
      return { json: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'find_custodian', input: { query: 'یوسفی' } }] } };
    }
    const result = body.messages.at(-1).content[0];
    assert.equal(result.type, 'tool_result'); assert.match(result.content, /10212/);
    return { json: { stop_reason: 'end_turn', content: [{ type: 'text', text: '```json\n{"intent":"charge","reply":"شارژ یوسفی","charge":{"amount_rial":200000000,"custodian":"yousefi"}}\n```' }] } };
  };
  const b = boot({ claude });
  b.rt.props.set('ANTHROPIC_API_KEY', 'sk-test');
  const admin = b.login('admin', 'Adm1n-strong');
  const img = ok(b.rt.api('upload', { name: 'r.png', type: 'image/png', data: png }, admin));
  const plan = ok(b.rt.api('agent', { text: 'یوسفی را ۲۰۰ میلیون ریال شارژ کن', fileIds: [img.id] }, admin));
  assert.equal(plan.intent, 'charge'); assert.deepEqual(plan.steps, ['find_custodian']);
  assert.equal(b.rt.fetches[0].headers['x-api-key'], 'sk-test');
  assert.equal(b.rt.fetches[0].body.model, 'claude-sonnet-5-5');
  // custodian gets no finance tools and cannot read another fund through a tool
  const c2 = boot({ claude: body => { assert.ok(!body.tools.some(t => t.name === 'list_funds')); return { json: { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"intent":"balance","reply":"ok"}' }] } }; } });
  c2.rt.props.set('ANTHROPIC_API_KEY', 'k');
  assert.equal(ok(c2.rt.api('agent', { text: 'مانده' }, c2.cust)).intent, 'balance');
});

test('doPost JSON API works for externally hosted pages', () => {
  const rt = createRuntime(); rt.setup();
  const out = rt.ctx.__doPost({ postData: { contents: JSON.stringify({ action: 'login', payload: { username: 'admin', password: 'admin' } }) } });
  assert.equal(JSON.parse(out.text).ok, true);
});
