// Writes go to the server, which re-checks permissions and the Rule Engine.
// The page checks the same rules first only to give instant feedback.
import { state, mutate } from './store.js';
import { me, can, role, fundData, check } from './core.js';

const deny = () => { throw new Error('این کار در دسترسی شما نیست.'); };
const strip = list => (list || []).map(f => ({ id: f.id }));

export async function saveExpense(draft, fid, requestId) {
  if (!can('expense')) deny();
  if (!state.settings.rulesConfirmed) throw new Error('حسابدار هنوز قوانین تنخواه را تأیید نکرده است.');
  const r = check(fid, draft);
  if (r.blocks.length) throw new Error(r.blocks[0]);
  const out = await mutate('saveExpense', { fund: fid, requestId, draft: { ...draft, att: undefined, invoices: strip(draft.invoices), slips: strip(draft.slips) } });
  return out;
}
export const voidExpense = id => mutate('voidExpense', { id });
export const deleteExpense = (id, expectedUpdated, reason, requestId) => mutate('deleteExpense', { id, expectedUpdated, reason, requestId });
export const restoreExpense = id => mutate('restoreExpense', { id });
export const saveOpening = payload => mutate('saveOpening', payload);
export const recordSettlement = payload => mutate('recordSettlement', payload);
export const commitImport = payload => mutate('commitImport', payload);
export const markPosted = id => mutate('markPosted', { id, confirm: true });

export function coverCandidates(fid, from, to) {
  return fundData(fid).expenses.filter(e => ['ready', 'needs_docs', 'returned'].includes(e.status) && e.date >= from && e.date <= to)
    .map(e => ({ ...e, check: check(fid, e) })).sort((a, b) => a.date.localeCompare(b.date));
}
export async function submitCover(fid, from, to, requestId) {
  if (!can('cover')) deny();
  if (!coverCandidates(fid, from, to).some(i => i.check.status === 'ready')) throw new Error('در این بازه هزینهٔ آماده‌ای نیست.');
  return mutate('submitCover', { fund: fid, from, to, requestId });
}
export async function recordCharge(fid, amount, extra = {}) {
  if (!can('charge')) deny();
  return mutate('recordCharge', { fund: fid, amount, ...extra });
}
export const decideCover = (id, decisions, outcome, reason = '') => mutate('decideCover', { id, decisions, outcome, reason });
export const setVoucherNo = (id, no) => mutate('setVoucherNo', { id, no });
export const saveSettings = (settings, categories, confirm) => mutate('saveSettings', { settings, categories, confirm });
export const importAccounts = accounts => mutate('importAccounts', { accounts });
export const saveMember = data => mutate('saveMember', data);
export const changePassword = (oldPass, newPass) => mutate('changePassword', { old: oldPass, new: newPass });
export { me, role };
