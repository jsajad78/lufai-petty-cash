// Adversarial integration cases against the real GAS source, using in-memory service doubles.
// These tests do not represent a production Google concurrency or live-provider test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime } from './gas-mock.mjs';
import { addDaysJ } from '../web/jalali.js';
import { fundBalance } from '../web/rules.js';

const ok = r => { assert.equal(r.ok, true, r.error); return r.data; };
const fail = (r, re) => { assert.equal(r.ok, false, 'expected rejection'); if (re) assert.match(r.error, re); };
const password = (rt, u) => rt.sheetRows('رمزهای اولیه').find(r => r[0] === u)[3];
const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
function boot() {
  const rt = createRuntime(); rt.setup();
  const login = u => {
    const old = password(rt, u), token = ok(rt.api('login', { username: u, password: old })).token;
    ok(rt.api('changePassword', { old, new: u + '-security123' }, token));
    return token;
  };
  const admin = login('admin'), acc = login('bagherzadeh'), cust = login('yousefi'), other = login('tati');
  const st = ok(rt.api('state', {}, acc));
  ok(rt.api('saveSettings', { settings: { ...st.settings, payableCode: '321209', receivableCode: '121308' }, categories: st.categories, confirm: true }, acc));
  return { rt, admin, acc, cust, other, today: st.today };
}
const draft = (b, extra = {}) => ({ amount: 800000, date: b.today, description: 'نان', categoryId: 'food', method: 'cash', paymentSource: 'petty_cash', ...extra });
const expense = (b, extra = {}) => ok(b.rt.api('saveExpense', { draft: draft(b, extra) }, b.cust));
const snapshot = (rt, table) => JSON.stringify(rt.sheetRows(table));
function balances(b) {
  const s = ok(b.rt.api('state', {}, b.cust));
  return fundBalance(s.charges, s.expenses, s.openings[0], s.settlements);
}

test('cross-owner file attachment cannot grant access to another fund receipt', () => {
  const b = boot();
  const file = ok(b.rt.api('upload', { name: 'private.png', type: 'image/png', data: png }, b.cust));
  const before = snapshot(b.rt, 'Expenses');
  fail(b.rt.api('saveExpense', { draft: draft(b, { invoices: [{ id: file.id }] }) }, b.other), /پیوست|دسترسی/);
  assert.equal(snapshot(b.rt, 'Expenses'), before);
  fail(b.rt.api('getFile', { id: file.id }, b.other), /دسترسی/);
  ok(b.rt.api('getFile', { id: file.id }, b.cust));
});

test('unregistered Drive ids are rejected for finance reads and AI before provider access', () => {
  const b = boot(); b.rt.props.set('DEEPSEEK_API_KEY', 'fake-test-key');
  fail(b.rt.api('getFile', { id: 'outside-application' }, b.admin), /دسترسی/);
  fail(b.rt.api('agent', { text: 'این فایل را بخوان', fileIds: ['outside-application'] }, b.admin), /دسترسی/);
  assert.equal(b.rt.fetches.length, 0);
});

test('stale edits/deletes and unknown expense ids cannot overwrite, recreate or remove a row', () => {
  const b = boot(), first = expense(b);
  const next = ok(b.rt.api('saveExpense', { draft: { ...first, expectedUpdated: first.updated, amount: 900000 } }, b.cust));
  assert.notEqual(next.updated, first.updated, 'version advances even within one millisecond');
  fail(b.rt.api('saveExpense', { draft: { ...first, amount: 1000000, expectedUpdated: first.updated } }, b.cust), /تغییر/);
  fail(b.rt.api('deleteExpense', { id: first.id, expectedUpdated: first.updated, reason: 'تکراری' }, b.cust), /تغییر/);
  fail(b.rt.api('deleteExpense', { id: first.id, expectedUpdated: next.updated, reason: 'تکراری' }, b.other), /خودتان/);
  fail(b.rt.api('saveExpense', { draft: { ...draft(b), id: 'non-existent' } }, b.cust), /پیدا نشد/);
  ok(b.rt.api('deleteExpense', { id: next.id, expectedUpdated: next.updated, reason: 'اشتباه در ثبت' }, b.cust));
  let s = ok(b.rt.api('state', {}, b.cust));
  assert.equal(s.expenses.length, 0); assert.equal(s.trash.length, 1);
  fail(b.rt.api('restoreExpense', { id: next.id }, b.other), /خودتان/);
  const restored = ok(b.rt.api('restoreExpense', { id: next.id }, b.cust));
  assert.equal(restored.amount, 900000); assert.notEqual(restored.updated, next.updated);
  s = ok(b.rt.api('state', {}, b.cust)); assert.equal(s.trash.length, 0); assert.equal(s.expenses.length, 1);
});

test('idempotency returns the same write result and refuses reuse with different content', () => {
  const b = boot(), request = { fund: 'yousefi', amount: 10000000, date: b.today, reference: 'test', requestId: 'test-charge-0001' };
  const first = ok(b.rt.api('recordCharge', request, b.acc));
  const again = ok(b.rt.api('recordCharge', { ...request }, b.acc));
  assert.deepEqual(again, first);
  fail(b.rt.api('recordCharge', { ...request, amount: 11000000 }, b.acc), /شناسه درخواست/);
  const charges = ok(b.rt.api('state', {}, b.acc)).charges;
  assert.equal(charges.length, 1); assert.equal(charges[0].amount, 10000000);
});

test('a write interrupted after cash row commit is recovered exactly once before the next read', () => {
  const b = boot(), audit = b.rt.sheets.get('Audit'), original = audit.getRange.bind(audit);
  let failures = 2;
  audit.getRange = (...args) => {
    const range = original(...args), write = range.setValues.bind(range);
    range.setValues = values => {
      if (failures > 0 && args[0] > 1) { failures -= 1; throw new Error('injected sheet write failure'); }
      return write(values);
    };
    return range;
  };
  const req = { requestId: 'recover-charge-0001', fund: 'yousefi', date: b.today, amount: 12000000, reference: 'recovery test' };
  const interrupted = b.rt.api('recordCharge', req, b.acc);
  fail(interrupted, /بازیابی/);
  assert.equal(interrupted.pending, true);
  const interruptedRecovery = b.rt.api('recordCharge', req, b.acc);
  fail(interruptedRecovery, /بازیابی/);
  assert.equal(interruptedRecovery.pending, true, 'failed replay must preserve the original retry id in the client');
  assert.equal(b.rt.sheetRows('Charges').length, 2, 'cash row was physically written before the failure');
  const requestColumns = b.rt.sheetRows('Requests')[0];
  const statusIndex = requestColumns.indexOf('status');
  assert.ok(b.rt.sheetRows('Requests').slice(1).some(r => r[statusIndex] === 'pending'));
  // A local AI tool read must also recover: the main API lock is released while
  // the provider is running, so a new partial write can appear between rounds.
  const summary = b.rt.ctx.runTool_(b.rt.ctx.userBy_('bagherzadeh'), 'get_fund', { custodian: 'yousefi' });
  assert.equal(summary.balance, 12000000);
  // api() clears per-invocation caches and replays the durable journal before reads.
  const state = ok(b.rt.api('state', {}, b.acc));
  assert.equal(state.charges.length, 1); assert.equal(state.charges[0].amount, 12000000);
  assert.ok(!b.rt.sheetRows('Requests').slice(1).some(r => r[statusIndex] === 'pending'));
  assert.equal(ok(b.rt.api('recordCharge', req, b.acc)).id, state.charges[0].id);
  assert.equal(ok(b.rt.api('state', {}, b.acc)).charges.length, 1);
});

test('password reset invalidates all existing sessions and requires changing the new temporary password', () => {
  const b = boot();
  const second = ok(b.rt.api('login', { username: 'yousefi', password: 'yousefi-security123' })).token;
  const reset = ok(b.rt.api('saveMember', { username: 'yousefi', name: 'کاربر آزمون', role: 'custodian', detailCode: '10212', active: true, resetPassword: true }, b.admin));
  assert.equal(b.rt.api('state', {}, b.cust).auth, true);
  assert.equal(b.rt.api('state', {}, second).auth, true);
  fail(b.rt.api('login', { username: 'yousefi', password: 'yousefi-security123' }), /اشتباه/);
  const token = ok(b.rt.api('login', { username: 'yousefi', password: reset.tempPassword })).token;
  assert.equal(ok(b.rt.api('state', {}, token)).me.mustChange, true);
  fail(b.rt.api('saveExpense', { draft: draft(b) }, token), /رمز/);
});

test('opening balances and settlements enforce role, cutoff, ownership and available cash', () => {
  const b = boot(), cutoff = addDaysJ(b.today, -1), opening = { fund: 'yousefi', date: cutoff, amount: 5000000, confirm: true, source: { note: 'مانده تأییدشده دفتر نمونه' } };
  fail(b.rt.api('saveOpening', opening, b.cust), /دسترسی/);
  fail(b.rt.api('saveOpening', { ...opening, confirm: false }, b.acc), /تأیید/);
  for (const amount of [null, '', '   ', true]) {
    fail(b.rt.api('saveOpening', { ...opening, amount }, b.acc), /مبلغ/);
    fail(b.rt.api('recordCharge', { fund: 'yousefi', amount }, b.acc), /مبلغ/);
    fail(b.rt.api('saveExpense', { draft: draft(b, { amount }) }, b.cust), /مبلغ/);
  }
  ok(b.rt.api('saveOpening', opening, b.acc));
  fail(b.rt.api('saveOpening', opening, b.acc), /قبلاً/);
  fail(b.rt.api('recordCharge', { fund: 'yousefi', date: cutoff, amount: 100 }, b.acc), /برش/);
  fail(b.rt.api('saveExpense', { draft: draft(b, { date: cutoff }) }, b.cust), /برش/);
  ok(b.rt.api('recordCharge', { fund: 'yousefi', date: b.today, amount: 2000000 }, b.acc));
  expense(b, { amount: 1000000 });
  assert.equal(balances(b).balance, 6000000);
  const settlement = { fund: 'yousefi', date: b.today, amount: 2000000, kind: 'cash_return', reference: 'رسید برگشت' };
  fail(b.rt.api('recordSettlement', settlement, b.cust), /دسترسی/);
  fail(b.rt.api('recordSettlement', { ...settlement, amount: 7000000 }, b.acc), /بیشتر/);
  ok(b.rt.api('recordSettlement', settlement, b.acc));
  assert.equal(balances(b).balance, 4000000);
  const otherState = ok(b.rt.api('state', {}, b.other));
  assert.equal(otherState.openings.length, 0); assert.equal(otherState.settlements.length, 0);
  fail(b.rt.api('ledger', { fund: 'yousefi' }, b.other), /خودتان/);
  assert.equal(ok(b.rt.api('ledger', {}, b.cust)).closingBalance, 4000000);
});

test('personal reimbursements and rejected recoveries never masquerade as petty-cash charges', () => {
  const b = boot();
  ok(b.rt.api('recordCharge', { fund: 'yousefi', date: b.today, amount: 10000000 }, b.acc));
  const personal = expense(b, { amount: 500000, paymentSource: 'personal' });
  const rejected = expense(b, { amount: 800000, description: 'مصرف شخصی از تنخواه' });
  const cover = ok(b.rt.api('submitCover', { from: b.today, to: b.today }, b.cust));
  ok(b.rt.api('decideCover', { id: cover.id, outcome: 'approve', decisions: { [rejected.id]: { status: 'rejected', reason: 'خارج از مصارف شرکت' } } }, b.acc));
  assert.equal(balances(b).balance, 9200000);
  assert.equal(balances(b).personalBalance, personal.amount);
  assert.equal(balances(b).rejectedDebt, rejected.amount);
  fail(b.rt.api('recordSettlement', { fund: 'yousefi', date: b.today, amount: 600000, kind: 'personal_reimbursement', reference: 'x' }, b.acc), /بیشتر/);
  ok(b.rt.api('recordSettlement', { fund: 'yousefi', date: b.today, amount: 500000, kind: 'personal_reimbursement', reference: 'paid personal' }, b.acc));
  assert.equal(balances(b).balance, 9200000); assert.equal(balances(b).personalBalance, 0);
  ok(b.rt.api('recordSettlement', { fund: 'yousefi', date: b.today, amount: 800000, kind: 'rejected_recovery', reference: 'returned to fund' }, b.acc));
  assert.equal(balances(b).balance, 10000000); assert.equal(balances(b).rejectedDebt, 0);
});

test('conversation history is private to its author, idempotent and contains only validated references', () => {
  const b = boot();
  const file = ok(b.rt.api('upload', { name: 'receipt.png', type: 'image/png', data: png }, b.cust));
  const input = { requestId: 'save-chat-once-0001', text: 'این هزینه ثبت شود؟', reply: 'پیش‌نویس آماده است.', provider: 'deepseek',
    user: 'admin', created: 'fake-date', fund: 'yousefi', steps: ['get_fund', 'deleteRow'], files: [{ id: file.id, name: 'spoofed', data: 'must-not-store' }], actions: [{ action: 'deleteRow' }] };
  const saved = ok(b.rt.api('saveConversation', input, b.cust));
  assert.equal(saved.user, 'yousefi'); assert.notEqual(saved.created, 'fake-date');
  assert.deepEqual(saved.steps, ['get_fund']); assert.equal(saved.files[0].name, 'receipt.png');
  assert.ok(!JSON.stringify(saved).includes('must-not-store')); assert.equal(saved.actions, undefined);
  assert.equal(ok(b.rt.api('saveConversation', { ...input }, b.cust)).id, saved.id);
  assert.equal(ok(b.rt.api('state', {}, b.cust)).chatLog.length, 1);
  assert.equal(ok(b.rt.api('state', {}, b.other)).chatLog.length, 0);
  assert.equal(ok(b.rt.api('state', {}, b.admin)).chatLog.length, 0, 'allFunds does not grant another user chat access');
  const accountant = ok(b.rt.api('saveConversation', { text: 'سلام', reply: 'سلام', provider: 'rules', files: [] }, b.acc));
  assert.equal(accountant.user, 'bagherzadeh');
  assert.equal(ok(b.rt.api('state', {}, b.acc)).chatLog.length, 1);
  fail(b.rt.api('saveConversation', { text: 'فایل', files: [file.id] }, b.other), /دسترسی/);
  fail(b.rt.api('saveConversation', { text: 'فایل', files: ['outside-app'] }, b.admin), /دسترسی/);
  fail(b.rt.api('saveConversation', { text: 'حساب', fund: 'tati' }, b.cust), /خودتان/);
});
