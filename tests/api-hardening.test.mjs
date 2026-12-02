// API/security hardening regressions: action dispatch, doPost input, journal secrecy, provider errors,
// login timing and colloquial Toman ambiguity on the server-side agent plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRuntime } from './gas-mock.mjs';

const ok = r => { assert.equal(r.ok, true, r.error); return r.data; };
const fail = (r, re) => { assert.equal(r.ok, false, 'expected rejection'); if (re) assert.match(r.error, re); };
const complete = plan => ({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(plan) } }] });
function boot(ai) {
  const rt = createRuntime({ ai }); rt.setup();
  const login = u => {
    const old = rt.sheetRows('رمزهای اولیه').find(r => r[0] === u)[3], token = ok(rt.api('login', { username: u, password: old })).token;
    ok(rt.api('changePassword', { old, new: u + '-hardening1' }, token));
    return token;
  };
  const admin = login('admin'), acc = login('bagherzadeh'), cust = login('yousefi');
  const st = ok(rt.api('state', {}, acc));
  ok(rt.api('saveSettings', { settings: { ...st.settings, payableCode: '321209', receivableCode: '121308' }, categories: st.categories, confirm: true }, acc));
  return { rt, admin, acc, cust, today: st.today };
}

test('Object.prototype names are not API actions and never return the password hash', () => {
  const b = boot();
  for (const action of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf']) {
    const out = b.rt.api(action, {}, b.cust);
    fail(out, /ناشناخته/);
    assert.ok(!/salt|hash/.test(JSON.stringify(out)), action + ' leaked credential fields');
  }
  const salt = b.rt.ctx.userBy_('yousefi').salt;
  assert.ok(!JSON.stringify(b.rt.sheetRows('Requests')).includes(salt), 'no journal response holds a user salt');
});

test('doPost answers malformed or non-object bodies with JSON instead of a script error page', () => {
  const rt = createRuntime(); rt.setup();
  for (const body of ['null', '', '{', '[]', '7', '"text"']) {
    let text;
    assert.doesNotThrow(() => { text = rt.ctx.__doPost({ postData: { contents: body } }).text; }, body);
    const out = JSON.parse(text);
    assert.equal(out.ok, false);
    assert.ok(!/line|Code\.gs|TypeError|Cannot read/.test(text), body + ' leaked internals');
  }
  assert.doesNotThrow(() => rt.ctx.__doPost({}));
});

test('doPost and google.script.run share one idempotency boundary', () => {
  const b = boot();
  const req = { fund: 'yousefi', amount: 5000000, date: b.today, reference: 'proxy', requestId: 'proxy-retry-0001' };
  const viaPost = JSON.parse(b.rt.ctx.__doPost({ postData: { contents: JSON.stringify({ action: 'recordCharge', payload: req, token: b.acc }) } }).text);
  const viaRun = ok(b.rt.api('recordCharge', { ...req }, b.acc));
  assert.equal(viaPost.ok, true); assert.deepEqual(viaRun, viaPost.data);
  assert.equal(ok(b.rt.api('state', {}, b.acc)).charges.length, 1);
});

test('password change journal does not keep a fast unsalted hash of the passwords', () => {
  const b = boot();
  const payload = { old: 'yousefi-hardening1', new: 'Another-pass-77' };
  ok(b.rt.api('changePassword', { ...payload, requestId: 'pw-change-0001' }, b.cust));
  const plainDigest = createHash('sha256').update('changePassword:' + JSON.stringify(payload), 'utf8').digest('hex');
  const journal = JSON.stringify(b.rt.sheetRows('Requests')) + JSON.stringify(b.rt.sheetRows('OperationChunks'));
  assert.ok(!journal.includes(plainDigest), 'request digest must not be a plain SHA-256 of the passwords');
  assert.ok(!journal.includes('Another-pass-77') && !journal.includes('yousefi-hardening1'));
  // Retry stays idempotent; the same id with different content is still refused.
  ok(b.rt.api('changePassword', { ...payload, requestId: 'pw-change-0001' }, b.cust));
  fail(b.rt.api('changePassword', { old: 'Another-pass-77', new: 'Third-pass-888', requestId: 'pw-change-0001' }, b.cust), /شناسه درخواست/);
  ok(b.rt.api('login', { username: 'yousefi', password: 'Another-pass-77' }));
});

test('network exceptions from the provider are reduced to a code before reaching the browser', () => {
  const b = boot(() => { throw new Error('Exception: Address unavailable: https://api.deepseek.com/chat/completions'); });
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  const out = b.rt.api('agent', { text: 'سلام' }, b.cust);
  assert.equal(out.ok, false);
  assert.ok(!/deepseek\.com|Address|Exception|test-key/.test(out.error), out.error);
  assert.equal(b.rt.ctx.aiHealth_(b.rt.ctx.userBy_('admin')).reason, 'provider_unavailable');
});

test('internal script errors are not echoed to the browser', () => {
  const b = boot();
  const st = ok(b.rt.api('state', {}, b.acc));
  const out = b.rt.api('saveSettings', { settings: st.settings, categories: [null] }, b.acc);
  assert.equal(out.ok, false);
  assert.ok(!/Cannot read|properties|undefined|null/.test(out.error), out.error);
});

test('unknown usernames cost the same password work as real ones (no fast enumeration)', () => {
  const rt = createRuntime(); rt.setup();
  const original = rt.ctx.Utilities.computeDigest; let calls = 0;
  rt.ctx.Utilities.computeDigest = (...a) => { calls++; return original(...a); };
  fail(rt.api('login', { username: 'nobody-here', password: 'x' }), /اشتباه/);
  const unknown = calls; calls = 0;
  fail(rt.api('login', { username: 'tati', password: 'x' }), /اشتباه/);
  assert.ok(unknown >= calls && calls > 1000, `unknown=${unknown} known=${calls}`);
});

test('model guesses for colloquial «۵۰ تومن» are cleared server-side and turned into a unit question', () => {
  let reply;
  const b = boot(() => complete(reply));
  b.rt.props.set('DEEPSEEK_API_KEY', 'test-key');
  reply = { intent: 'expense', reply: 'ثبت شد', expenses: [{ amount_rial: 500000, description: 'نان', date: b.today, method: 'cash', paymentSource: 'petty_cash' }] };
  let p = ok(b.rt.api('agent', { text: '۵۰ تومن نان خریدم نقدی' }, b.cust));
  assert.equal(p.expenses[0].amount_rial, null);
  assert.ok(p.questions.some(q => /واحد/.test(q)));
  reply = { intent: 'charge', reply: 'شارژ', charge: { amount_rial: 500000000, custodian: 'yousefi' } };
  p = ok(b.rt.api('agent', { text: 'تنخواه یوسفی رو ۵۰ تومن شارژ کن', fund: 'yousefi' }, b.acc));
  assert.equal(p.charge.amount_rial, null);
  assert.ok(p.questions.some(q => /واحد/.test(q)));
  // Explicit scale stays untouched.
  reply = { intent: 'expense', reply: 'ok', expenses: [{ amount_rial: 500000, description: 'نان', date: b.today, method: 'cash' }] };
  p = ok(b.rt.api('agent', { text: '۵۰ هزار تومان نان خریدم' }, b.cust));
  assert.equal(p.expenses[0].amount_rial, 500000);
});
