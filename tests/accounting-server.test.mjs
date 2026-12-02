// Server-side accounting boundaries: voucher numbering and recoverable delete/restore cash effects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime } from './gas-mock.mjs';
import { fundBalance } from '../web/rules.js';

const ok = r => { assert.equal(r.ok, true, r.error); return r.data; };
const fail = (r, re) => { assert.equal(r.ok, false, 'expected failure'); if (re) assert.match(r.error, re); };
const passOf = (rt, user) => rt.sheetRows('رمزهای اولیه').find(r => r[0] === user)[3];
function boot() {
  const rt = createRuntime(); rt.setup();
  const login = u => { const p = passOf(rt, u); const t = ok(rt.api('login', { username: u, password: p })).token; ok(rt.api('changePassword', { old: p, new: 'Strong-' + u + '-1' }, t)); return t; };
  const acc = login('bagherzadeh');
  const st = ok(rt.api('state', {}, acc));
  ok(rt.api('saveSettings', { settings: { ...st.settings, receivableCode: '121308', payableCode: '321209' }, categories: st.categories, confirm: true }, acc));
  return { rt, acc, cust: login('yousefi') };
}
const balanceOf = (rt, token) => { const s = ok(rt.api('state', {}, token)); return fundBalance(s.charges, s.expenses.filter(e => e.custodian === 'yousefi'), s.openings[0] || null, s.settlements); };
function approvedCover(rt, acc, cust, amount) {
  const today = ok(rt.api('state', {}, cust)).today;
  ok(rt.api('saveExpense', { draft: { amount, date: today, description: 'نان ' + amount, categoryId: 'food', method: 'cash' } }, cust));
  const cover = ok(rt.api('submitCover', { from: today, to: today }, cust));
  return ok(rt.api('decideCover', { id: cover.id, outcome: 'approve', decisions: {} }, acc));
}

test('voucher number must be a positive exportable integer and unique by value within the year', () => {
  const { rt, acc, cust } = boot();
  ok(rt.api('recordCharge', { fund: 'yousefi', amount: 10_000_000, reference: 'r' }, acc));
  const first = approvedCover(rt, acc, cust, 100_000);
  fail(rt.api('setVoucherNo', { id: first.id, no: '0' }, acc), /مثبت/);
  fail(rt.api('setVoucherNo', { id: first.id, no: '1234567890123456' }, acc), /مثبت/);
  ok(rt.api('setVoucherNo', { id: first.id, no: '0012' }, acc));
  assert.equal(ok(rt.api('state', {}, acc)).covers.find(c => c.id === first.id).voucher.no, '12');
  const second = approvedCover(rt, acc, cust, 200_000);
  fail(rt.api('setVoucherNo', { id: second.id, no: '12' }, acc), /همین سال/);
  fail(rt.api('setVoucherNo', { id: second.id, no: '۰۱۲' }, acc), /همین سال/);
  ok(rt.api('setVoucherNo', { id: second.id, no: '13' }, acc));
});

test('recoverable delete returns the wrong row to cash and restore takes it back exactly', () => {
  const { rt, acc, cust } = boot();
  ok(rt.api('recordCharge', { fund: 'yousefi', amount: 5_000_000, reference: 'r' }, acc));
  const today = ok(rt.api('state', {}, cust)).today;
  const petty = ok(rt.api('saveExpense', { draft: { amount: 700_000, date: today, description: 'نان', categoryId: 'food', method: 'cash' } }, cust));
  const personal = ok(rt.api('saveExpense', { draft: { amount: 900_000, date: today, description: 'بنزین', categoryId: 'fuel', method: 'cash', paymentSource: 'personal' } }, cust));
  assert.equal(balanceOf(rt, acc).balance, 4_300_000);
  ok(rt.api('deleteExpense', { id: petty.id, reason: 'ثبت تکراری', expectedUpdated: petty.updated }, cust));
  ok(rt.api('deleteExpense', { id: personal.id, reason: 'ثبت اشتباه', expectedUpdated: personal.updated }, cust));
  let b = balanceOf(rt, acc);
  assert.equal(b.balance, 5_000_000); assert.equal(b.personalSpent, 0);
  ok(rt.api('restoreExpense', { id: petty.id }, cust)); ok(rt.api('restoreExpense', { id: personal.id }, cust));
  b = balanceOf(rt, acc);
  assert.equal(b.balance, 4_300_000); assert.equal(b.personalPending, 900_000); assert.equal(b.personalBalance, 0);
  fail(rt.api('restoreExpense', { id: petty.id }, cust));
});
