import { ClientError, clean, code, date, deny, digits, email, integer, missing, now, parse, rows, stmt, uuid } from './common.js';
import { manageCatalog } from './accounts.js';
import { usernameFor } from './auth.js';

const funds = 'JOIN members m ON m.email=r.custodian';
const roster = {
  expenses: {
    table: 'expenses', join: funds, search: "r.description||' '||r.reference||' '||m.name",
    fields: `r.*,m.name AS person,
      (SELECT json_object('key',key,'name',name,'type',type) FROM attachments WHERE key=r.payment) AS payment_file,
      (SELECT json_group_array(json_object('key',a.key,'name',a.name,'type',a.type))
        FROM json_each(r.invoices) j JOIN attachments a ON a.key=j.value) AS invoice_files`,
  },
  charges: { table: 'charges', join: funds, fields: 'r.*,m.name AS person', search: "r.description||' '||r.reference||' '||m.name" },
  covers: { table: 'covers', join: funds, fields: 'r.id,r.number,r.seq,r.status,r.total,r.voucher_no,r.voucher_date,r.created,m.name AS person', search: "COALESCE(r.number,r.seq)||' '||COALESCE(r.voucher_no,'')||' '||m.name" },
  withdrawals: { table: 'personal_withdrawals', join: funds, fields: 'r.*,m.name AS person', search: "r.description||' '||r.reference||' '||m.name" },
  attachments: { table: 'attachments', join: funds, fields: 'r.key AS id,r.name,r.type,r.bytes,m.name AS person', search: "r.name||' '||m.name" },
  members: { table: 'members', fields: 'r.email AS id,r.name,r.role,r.active', search: "r.name||' '||r.email" },
  requests: { table: 'app_credentials', fields: 'r.email AS id,r.name,r.role,r.created', search: "r.name||' '||r.email", filter: ' AND NOT EXISTS(SELECT 1 FROM members m WHERE m.email=r.email)' },
  categories: { table: 'categories', fields: 'r.*', search: "r.name||' '||r.code||' '||r.detail" },
  centers: { table: 'cost_centers', fields: 'r.*', search: "r.name||' '||r.code" },
  accounts: { table: 'account_catalog', fields: "r.level||':'||r.code AS id,r.level,r.code,r.name,r.parent,r.archived", search: "r.name||' '||r.code" },
  details: { table: 'fund_details', join: funds, fields: 'r.custodian AS id,r.code,m.name AS person', search: "m.name||' '||r.code" },
};

function requireOwner(user) {
  if (user.role !== 'owner') deny();
}

export async function adminList(db, user, params) {
  requireOwner(user);
  const section = params.get('section');
  if (!Object.hasOwn(roster, section)) missing();
  const config = roster[section];
  const query = clean(params.get('q'), 'عبارت جست‌وجو', 120, false);
  const page = integer(params.get('page') ?? 0, 'شماره صفحه', 0, 100000);
  const data = await rows(stmt(db, `SELECT ${config.fields} FROM ${config.table} r ${config.join ?? ''}
    WHERE instr(lower(${config.search}),lower(?))>0${config.filter ?? ''}
    ORDER BY r.rowid DESC LIMIT 51 OFFSET ?`, query, page * 50));
  const items = data.slice(0, 50);
  if (section === 'expenses') {
    for (const row of items) {
      row.payment_file = row.payment_file ? parse(row.payment_file) : null;
      row.invoice_files = parse(row.invoice_files);
    }
  }
  if (section === 'members') for (const row of items) row.username = usernameFor(row.id);
  return { items, more: data.length > 50 };
}

const balanceAfterCharge = `? + COALESCE((SELECT SUM(c.amount) FROM charges c WHERE c.custodian=r.custodian AND c.id<>r.id),0)
  >= COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.custodian=r.custodian AND e.state<>'void'),0)
  + COALESCE((SELECT SUM(p.amount) FROM personal_withdrawals p WHERE p.custodian=r.custodian AND p.returned_at IS NULL),0)`;

function changed(result, message) {
  if (!result.meta.changes) throw new ClientError(message, 409);
}

async function changeCharge(db, id, operation, input) {
  const message = 'شارژ پیدا نشد یا تغییر، مانده تنخواه را منفی می‌کند.';
  if (operation === 'delete') {
    changed(await stmt(db, 'DELETE FROM charges AS r WHERE id=? AND ' + balanceAfterCharge, id, 0).run(), message);
    return;
  }
  const value = integer(input.amount, 'مبلغ شارژ');
  const method = clean(input.method, 'روش پرداخت');
  if (!['transfer','paper','cash','card'].includes(method)) throw new ClientError('روش پرداخت معتبر نیست.');
  changed(await stmt(db, `UPDATE charges AS r SET amount=?,date=?,method=?,reference=?,description=?
    WHERE id=? AND (? >= r.amount OR ${balanceAfterCharge})`, value, date(input.date), method,
  clean(input.reference, 'شماره پیگیری', 100), clean(input.description, 'شرح', 250, false), id, value, value).run(), message);
}

async function changeCover(db, id, operation, input) {
  const cover = await stmt(db, 'SELECT * FROM covers WHERE id=?', id).first();
  if (!cover) missing();
  if (operation === 'reopen') {
    changed(await stmt(db, `UPDATE covers SET status='submitted',reviewed=NULL,reviewer=NULL,reason=NULL,
      voucher_no=NULL,voucher_date=NULL,voucher=NULL,flagged_total=0,debt_total=0,decisions='{}'
      WHERE id=? AND status='approved' AND EXISTS(SELECT 1 FROM expenses e WHERE e.cover_id=covers.id)`, id).run(),
    'فقط روکش تأییدشده دارای هزینه قابل بازگشایی است.');
    return;
  }
  if (operation === 'delete') {
    const result = await db.batch([
      stmt(db, "UPDATE expenses SET state='correct',cover_id=NULL,rev=rev+1,updated=? WHERE cover_id=? AND EXISTS(SELECT 1 FROM covers WHERE id=? AND status=? AND reviewed IS ?)",
        now(), id, id, cover.status, cover.reviewed),
      stmt(db, 'DELETE FROM covers WHERE id=? AND status=? AND reviewed IS ?', id, cover.status, cover.reviewed),
    ]);
    changed(result[1], 'روکش در فاصله بررسی تغییر کرد. صفحه را تازه کنید.');
    return;
  }
  const number = integer(input.number, 'شماره روکش', 1, 2147483647);
  const lines = cover.voucher ? parse(cover.voucher) : null;
  let voucherNo = cover.voucher_no;
  let voucherDate = cover.voucher_date;
  if (lines?.length) {
    voucherNo = integer(input.voucher_no, 'شماره سند', 1, 2147483647);
    voucherDate = date(input.voucher_date);
    const decisions = parse(cover.decisions);
    const lastExpense = parse(cover.snapshot).items.some(item => !decisions[item.seq] && item.date > voucherDate);
    if (lastExpense) throw new ClientError('تاریخ سند باید برابر یا بعد از تاریخ آخرین هزینه باشد.');
    if (number !== (cover.number ?? cover.seq)) lines.at(-1).description = 'هزینه‌های روکش تنخواه ' + number;
  }
  const voucher = lines ? JSON.stringify(lines) : null;
  const result = await db.batch([
    stmt(db, `UPDATE covers SET number=?,voucher_no=?,voucher_date=?,voucher=?
      WHERE id=? AND status=? AND reviewed IS ? AND voucher_no IS ? AND number IS ?`,
    number, voucherNo, voucherDate, voucher, id, cover.status, cover.reviewed, cover.voucher_no, cover.number),
    stmt(db, `UPDATE settings SET next_no=MAX(next_no,?) WHERE id=1 AND ? IS NOT NULL AND
      EXISTS(SELECT 1 FROM covers WHERE id=? AND voucher_no=? AND number=?)`,
    (voucherNo ?? 0) + 1, voucherNo, id, voucherNo, number),
  ]);
  changed(result[0], 'روکش در فاصله بررسی تغییر کرد. صفحه را تازه کنید.');
}

async function deleteExpense(db, id) {
  const result = await db.batch([
    stmt(db, 'DELETE FROM expense_revisions WHERE expense=? AND EXISTS(SELECT 1 FROM expenses WHERE id=? AND cover_id IS NULL)', id, id),
    stmt(db, 'DELETE FROM expenses WHERE id=? AND cover_id IS NULL', id),
  ]);
  changed(result[1], 'هزینه در یک روکش است. برای آزاد کردن ردیف‌ها، ابتدا همان روکش را حذف کنید.');
}

async function changeWithdrawal(env, id, operation, input, payment) {
  const db = env.DB;
  if (operation === 'delete') {
    changed(await stmt(db, 'DELETE FROM personal_withdrawals WHERE id=?', id).run(), 'برداشت پیدا نشد.');
    return;
  }
  const reference = clean(digits(input.reference), 'شماره پیگیری', 100);
  const returned = input.returned_reference == null ? null : clean(digits(input.returned_reference), 'شماره پیگیری برگشت', 100, false);
  const update = stmt(db, `UPDATE personal_withdrawals AS r SET amount=?,date=?,reference=?,description=?,payment=COALESCE(?,payment),
    returned_reference=CASE WHEN returned_at IS NOT NULL AND ?<>'' THEN ? ELSE returned_reference END
    WHERE id=? AND NOT EXISTS(SELECT 1 FROM expenses e WHERE e.custodian=r.custodian AND e.reference=? AND e.state<>'void')`,
  integer(input.amount, 'مبلغ برداشت'), date(input.date), reference, clean(input.description, 'شرح برداشت', 220),
  payment?.key ?? null, returned, returned, id, reference);
  const message = 'برداشت پیدا نشد یا شماره پیگیری با یک هزینه مشترک است.';
  if (!payment) {
    changed(await update.run(), message);
    return;
  }
  await env.BUCKET.put(payment.key, payment.file, { httpMetadata: { contentType: payment.type } });
  try {
    const result = await db.batch([
      stmt(db, `INSERT INTO attachments(key,custodian,name,type,bytes,sha)
        SELECT ?,custodian,?,?,?,? FROM personal_withdrawals WHERE id=?`,
      payment.key, payment.name, payment.type, payment.bytes, payment.sha, id),
      update,
      stmt(db, `DELETE FROM attachments WHERE key=? AND
        NOT EXISTS(SELECT 1 FROM personal_withdrawals WHERE id=? AND payment=?)`, payment.key, id, payment.key),
    ]);
    changed(result[1], message);
  } catch (error) {
    const metadata = await rows(stmt(db, 'SELECT key FROM attachments WHERE key=?', payment.key)).catch(() => null);
    if (metadata && !metadata.length) await env.BUCKET.delete(payment.key).catch(() => {});
    throw error;
  }
}

const attachmentUnused = `NOT EXISTS(SELECT 1 FROM expenses e WHERE e.payment=a.key OR EXISTS(SELECT 1 FROM json_each(e.invoices) WHERE value=a.key))
  AND NOT EXISTS(SELECT 1 FROM personal_withdrawals p WHERE p.payment=a.key)
  AND NOT EXISTS(SELECT 1 FROM expense_revisions r WHERE json_extract(r.snapshot,'$.payment')=a.key
    OR EXISTS(SELECT 1 FROM json_each(r.snapshot,'$.invoices') WHERE value=a.key))
  AND NOT EXISTS(SELECT 1 FROM covers c,json_each(c.snapshot,'$.items') i WHERE json_extract(i.value,'$.proof.key')=a.key
    OR EXISTS(SELECT 1 FROM json_each(i.value,'$.invoices') inv WHERE json_extract(inv.value,'$.key')=a.key))`;

async function changeAttachment(env, id, operation, input) {
  const db = env.DB;
  if (operation === 'edit') {
    changed(await stmt(db, 'UPDATE attachments SET name=? WHERE key=?', clean(input.name, 'نام فایل', 180), id).run(), 'ضمیمه پیدا نشد.');
    return;
  }
  const removal = await stmt(db, 'DELETE FROM attachments AS a WHERE a.key=? AND ' + attachmentUnused, id).run();
  if (!removal.meta.changes && await stmt(db, 'SELECT key FROM attachments WHERE key=?', id).first()) {
    throw new ClientError('این ضمیمه در هزینه، برداشت، روکش یا نسخه قبلی استفاده شده است.', 409);
  }
  await env.BUCKET.delete(id);
}

const memberHistory = `EXISTS(SELECT 1 FROM expenses WHERE custodian=m.email OR actor=m.email)
  OR EXISTS(SELECT 1 FROM charges WHERE custodian=m.email OR actor=m.email)
  OR EXISTS(SELECT 1 FROM covers WHERE custodian=m.email OR actor=m.email OR reviewer=m.email)
  OR EXISTS(SELECT 1 FROM expense_revisions WHERE actor=m.email)
  OR EXISTS(SELECT 1 FROM attachments WHERE custodian=m.email)
  OR EXISTS(SELECT 1 FROM personal_withdrawals WHERE custodian=m.email OR returned_by=m.email)`;

async function changeMember(db, address, operation, input) {
  const current = await stmt(db, 'SELECT role FROM members WHERE email=?', address).first();
  if (!current) missing();
  if (current.role === 'owner') {
    if (operation !== 'edit') deny();
    const name = clean(input.name, 'نام مدیر', 80);
    await stmt(db, "UPDATE members SET name=? WHERE email=? AND role='owner'", name, address).run();
    return 'edited';
  }
  const allowed = "EXISTS(SELECT 1 FROM members m WHERE m.email=? AND m.role<>'owner')";
  const removable = "EXISTS(SELECT 1 FROM members m WHERE m.email=? AND m.role<>'owner' AND NOT (" + memberHistory + '))';
  if (operation === 'delete') {
    const result = await db.batch([
      stmt(db, 'DELETE FROM app_sessions WHERE email=? AND ' + allowed, address, address),
      stmt(db, 'DELETE FROM app_credentials WHERE email=? AND ' + removable, address, address),
      stmt(db, 'DELETE FROM fund_centers WHERE custodian=? AND ' + removable, address, address),
      stmt(db, 'DELETE FROM fund_details WHERE custodian=? AND ' + removable, address, address),
      stmt(db, 'DELETE FROM members WHERE email=? AND ' + removable, address, address),
      stmt(db, "UPDATE members SET active=0 WHERE email=? AND role<>'owner'", address),
    ]);
    return result[4].meta.changes ? 'deleted' : 'disabled';
  }
  const name = clean(input.name, 'نام همکار', 80);
  const role = input.role;
  if (!['accountant','custodian'].includes(role)) throw new ClientError('نقش معتبر نیست.');
  const result = await db.batch([
    stmt(db, `UPDATE members AS m SET name=?,role=?,active=?
      WHERE email=? AND role<>'owner' AND (role=? OR NOT (${memberHistory}))`,
    name, role, Number(input.active !== false), address, role),
    stmt(db, 'UPDATE app_credentials SET role=?,name=? WHERE email=? AND EXISTS(SELECT 1 FROM members WHERE email=? AND role=? AND name=?)',
      role, name, address, address, role, name),
    stmt(db, 'DELETE FROM app_sessions WHERE email=? AND EXISTS(SELECT 1 FROM members WHERE email=? AND (active=0 OR role<>?))',
      address, address, current.role),
  ]);
  changed(result[0], 'برای تغییر نقش، ابتدا سوابق وابسته به این کاربر را تعیین تکلیف کنید.');
  return 'edited';
}

async function removeCategory(db, id) {
  const result = await db.batch([
    stmt(db, 'DELETE FROM categories WHERE id=? AND NOT EXISTS(SELECT 1 FROM expenses WHERE category=?)', id, id),
    stmt(db, 'UPDATE categories SET active=0 WHERE id=?', id),
  ]);
  return result[0].meta.changes ? 'deleted' : 'disabled';
}

async function changeCenter(db, id, operation, input) {
  if (operation === 'edit') {
    changed(await stmt(db, 'UPDATE cost_centers SET code=?,name=?,active=? WHERE id=?',
      code(input.code, 'کد مرکز', true), clean(input.name, 'نام مرکز', 120), Number(input.active !== false), id).run(), 'مرکز پیدا نشد.');
    return 'edited';
  }
  const reusable = 'NOT EXISTS(SELECT 1 FROM expenses WHERE center=?)';
  const result = await db.batch([
    stmt(db, 'DELETE FROM fund_centers WHERE center=? AND ' + reusable, id, id),
    stmt(db, 'DELETE FROM cost_centers WHERE id=? AND ' + reusable, id, id),
    stmt(db, 'UPDATE cost_centers SET active=0 WHERE id=?', id),
  ]);
  return result[1].meta.changes ? 'deleted' : 'disabled';
}

export async function adminChange(env, user, input, payment = null) {
  requireOwner(user);
  const { section, operation } = input;
  if (!Object.hasOwn(roster, section) || !['edit','delete','reopen'].includes(operation)) missing();
  if (operation === 'reopen' && section !== 'covers') missing();
  if (operation !== 'edit' && input.confirm !== true) throw new ClientError('حذف مورد را تأیید کنید.');
  const db = env.DB;
  switch (section) {
    case 'expenses':
      if (operation !== 'delete') missing();
      await deleteExpense(db, uuid(input.id));
      break;
    case 'charges': await changeCharge(db, uuid(input.id), operation, input); break;
    case 'covers': await changeCover(db, uuid(input.id), operation, input); break;
    case 'withdrawals': await changeWithdrawal(env, uuid(input.id), operation, input, payment); break;
    case 'attachments': await changeAttachment(env, uuid(input.id), operation, input); break;
    case 'members': return { outcome: await changeMember(db, email(input.id), operation, input) };
    case 'requests':
      if (operation !== 'delete') missing();
      await stmt(db, 'DELETE FROM app_credentials WHERE email=? AND NOT EXISTS(SELECT 1 FROM members WHERE email=?)',
        email(input.id), email(input.id)).run();
      break;
    case 'categories':
      if (operation !== 'delete') missing();
      return { outcome: await removeCategory(db, clean(input.id, 'شناسه دسته', 45)) };
    case 'centers': return { outcome: await changeCenter(db, uuid(input.id), operation, input) };
    case 'accounts': {
      const [level, account] = clean(input.id, 'حساب سپیدار', 70).split(':');
      await manageCatalog(db, { level, original: account, code: operation === 'delete' ? account : input.code,
        name: input.name, parent: input.parent, operation: operation === 'delete' ? 'remove' : 'edit' });
      return { outcome: operation === 'delete' ? 'disabled' : 'edited' };
    }
    case 'details':
      if (operation !== 'delete') missing();
      await stmt(db, 'DELETE FROM fund_details WHERE custodian=?', email(input.id)).run();
      break;
  }
  return { outcome: operation === 'delete' ? 'deleted' : 'edited' };
}
