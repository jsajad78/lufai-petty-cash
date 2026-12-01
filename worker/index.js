import assets from './assets.js';
import { adminChange, adminList } from './admin.js';
import { ClientError, clean, code, date, dateText, deny, digits, email, integer, missing, now, parse, rows, stmt, uuid } from './common.js';
import { authRoute, credential, provisionFixedUsers, signedInMember, usernameFor } from './auth.js';
import { allocateCenters, assignCenters, costCenters, ensureCostCenter, reviewCenters, reviewDecisions } from './company.js';
import { assertSepidarCodes, catalog, ensureDefaultCatalog, ledgerCustodians, manageCatalog, saveCatalog } from './accounts.js';
import { confirmReturn, exceptions, saveWithdrawal } from './exceptions.js';
import { coverWrites } from './covers.js';
import { coverPage, downloadBundle, sendFile, voucherFile } from './outputs.js';
import { autoLinkLedgerDetails, matchActiveLedgerDetail, seedLedger, seedLedgerCenters } from './ledger.js';
import { syncSheets } from './sheets.js';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
const finance = user => user.role === 'owner' || user.role === 'accountant';
const requireFinance = user => { if (!finance(user)) deny(); };
const requireOwner = user => { if (user.role !== 'owner') deny(); };
const requireExpenseEntry = user => { if (user.role === 'accountant') deny(); };
const methods = new Set(['transfer', 'paper', 'cash', 'card']);

async function fund(db, user, address) {
  if (address === user.email && user.role === 'accountant') deny();
  if (address && address !== user.email) {
    requireFinance(user);
    const selected = await stmt(db, `SELECT email FROM members WHERE email=? AND role IN ('owner','custodian')`, address).first();
    if (!selected) missing();
    return selected.email;
  }
  if (address || user.role === 'custodian') return user.email;
  // An accountant or the owner has no petty cash of their own, so start on the
  // first custodian instead of showing an empty fund under their own address.
  const selected = await stmt(db, `SELECT email FROM members WHERE role='custodian' AND active=1 ORDER BY name,email LIMIT 1`).first();
  return selected?.email ?? user.email;
}

async function state(env, user, address) {
  const db = env.DB;
  const target = await fund(db, user, address);
  const results = await db.batch([
    stmt(db, 'SELECT * FROM settings WHERE id=1'),
    stmt(db, 'SELECT id,name,code,detail,active FROM categories ORDER BY rowid'),
    stmt(db, `SELECT m.email,m.name,m.role,m.active,c.username AS account_username,CASE WHEN ?=1 THEN d.code END AS detail,
      (m.role='owner' AND (EXISTS(SELECT 1 FROM expenses e WHERE e.custodian=m.email)
        OR EXISTS(SELECT 1 FROM charges c WHERE c.custodian=m.email)
        OR EXISTS(SELECT 1 FROM covers c WHERE c.custodian=m.email)
        OR EXISTS(SELECT 1 FROM personal_withdrawals w WHERE w.custodian=m.email))) AS has_fund_history
      FROM members m LEFT JOIN fund_details d ON d.custodian=m.email
      LEFT JOIN app_credentials c ON c.email=m.email
      WHERE (m.role IN ('owner','custodian') OR ?=1) AND (?=1 OR m.email=?) ORDER BY m.name,m.email`,
      Number(finance(user)), Number(user.role === 'owner'), Number(finance(user)), user.email),
    stmt(db, 'SELECT code FROM fund_details WHERE custodian=?', target),
    stmt(db, `SELECT e.*, k.name AS category_name, c.status AS cover_status,
      json_extract(c.decisions,'$."'||e.seq||'"') AS debt_reason,c.flagged_total AS cover_flagged_total,
      (SELECT json_object('key',key,'name',name,'type',type) FROM attachments WHERE key=e.payment) AS payment_file,
      (SELECT json_group_array(json_object('key',a.key,'name',a.name,'type',a.type))
        FROM json_each(e.invoices) j JOIN attachments a ON a.key=j.value) AS invoice_files
      FROM expenses e JOIN categories k ON k.id=e.category LEFT JOIN covers c ON c.id=e.cover_id
      WHERE e.custodian=? ORDER BY e.seq DESC LIMIT 201`, target),
    stmt(db, 'SELECT seq,id,amount,date,method,reference,description,created FROM charges WHERE custodian=? ORDER BY seq DESC LIMIT 201', target),
    stmt(db, 'SELECT seq,id,number,balance_at_close,status,total,debt_total,flagged_total,created,reviewed,reason,voucher_no,json_array_length(snapshot,\'$.items\') AS item_count FROM covers WHERE custodian=? ORDER BY seq DESC LIMIT 201', target),
    stmt(db, `SELECT
      (SELECT COALESCE(SUM(amount),0) FROM charges WHERE custodian=?) AS charged,
      COALESCE(SUM(CASE WHEN e.state<>'void' THEN e.amount ELSE 0 END),0) AS spent,
      COALESCE(SUM(CASE WHEN c.status='approved' AND json_extract(c.decisions,'$."'||e.seq||'"') IS NULL THEN e.amount ELSE 0 END),0) AS approved,
      (SELECT COALESCE(SUM(amount),0) FROM personal_withdrawals WHERE custodian=? AND returned_at IS NULL) AS personal,
      COALESCE(SUM(CASE WHEN c.flagged_total>0 AND json_extract(c.decisions,'$."'||e.seq||'"') IS NOT NULL THEN 1 ELSE 0 END),0) AS flagged,
      COALESCE(SUM(CASE WHEN e.state='ready' AND e.cover_id IS NULL THEN 1 ELSE 0 END),0) AS ready,
      (SELECT COUNT(*) FROM covers WHERE status='submitted' AND custodian=?) AS pending
      FROM expenses e LEFT JOIN covers c ON c.id=e.cover_id WHERE e.custodian=?`, target, target, target, target),
  ]);
  const [config, categories, members, detail, expenses, charges, covers, summary] = results.map(r => r.results);
  const requests = user.role === 'owner' ? await rows(stmt(db, `SELECT c.email,c.name,c.role FROM app_credentials c
    WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.email=c.email)
    ORDER BY c.created LIMIT 100`)) : [];
  const reviewQueue = finance(user) ? await rows(stmt(db, `SELECT c.id,c.seq,c.number,c.total,c.created,m.name
    FROM covers c JOIN members m ON m.email=c.custodian
    WHERE c.status='submitted' ORDER BY c.seq DESC LIMIT 20`)) : [];
  const [centers, assigned] = await Promise.all([
    finance(user) ? rows(stmt(db, 'SELECT id,code,name,active FROM cost_centers ORDER BY name')) : [],
    finance(user) ? rows(stmt(db, `SELECT c.id,c.code,c.name FROM fund_centers f JOIN cost_centers c ON c.id=f.center
      WHERE f.custodian=? AND c.active=1 ORDER BY c.name`, target)) : [],
  ]);
  const followUp = finance(user) ? await stmt(db, `SELECT
    (SELECT COUNT(*) FROM covers c, json_each(c.decisions) WHERE c.flagged_total>0) AS flagged,
    (SELECT COALESCE(SUM(amount),0) FROM personal_withdrawals WHERE returned_at IS NULL) AS personal`).first() : null;
  const fundRoster = await rows(stmt(db, `SELECT m.email,m.name,COALESCE(d.code,'') AS detail,
    COALESCE((SELECT SUM(amount) FROM charges WHERE custodian=m.email),0) AS charged,
    COALESCE((SELECT SUM(amount) FROM expenses WHERE custodian=m.email AND state<>'void'),0) AS spent,
    COALESCE((SELECT SUM(amount) FROM personal_withdrawals WHERE custodian=m.email AND returned_at IS NULL),0) AS personal,
    (SELECT COUNT(*) FROM covers WHERE custodian=m.email AND status='submitted') AS pending,
    (SELECT COUNT(*) FROM expenses WHERE custodian=m.email AND state='ready' AND cover_id IS NULL) AS ready,
    (SELECT COUNT(*) FROM fund_centers f JOIN cost_centers k ON k.id=f.center AND k.active=1 WHERE f.custodian=m.email) AS centers,
    (SELECT MAX(at) FROM (SELECT created AS at FROM charges WHERE custodian=m.email
      UNION ALL SELECT created FROM expenses WHERE custodian=m.email
      UNION ALL SELECT created FROM covers WHERE custodian=m.email)) AS last_at
    FROM members m LEFT JOIN fund_details d ON d.custodian=m.email
    WHERE (m.role='custodian' OR (m.role='owner' AND (EXISTS(SELECT 1 FROM expenses e WHERE e.custodian=m.email)
        OR EXISTS(SELECT 1 FROM charges c WHERE c.custodian=m.email)
        OR EXISTS(SELECT 1 FROM covers c WHERE c.custodian=m.email)
        OR EXISTS(SELECT 1 FROM personal_withdrawals w WHERE w.custodian=m.email))))
      AND (m.active=1 OR EXISTS(SELECT 1 FROM expenses e WHERE e.custodian=m.email))
      AND (?=1 OR m.email=?)
    ORDER BY m.name,m.email`, Number(finance(user)), target));
  const { receivable_code, ...activeConfig } = config[0];
  return {
    requests, reviewQueue, centers, assigned, followUp,
    funds: fundRoster.map(fund => ({ ...fund, balance: fund.charged - fund.spent - fund.personal })),
    ledgerCustodians: user.role === 'owner' ? await ledgerRoster(db) : undefined,
    ledgerDetailCount: finance(user) ? (await stmt(db, `SELECT COUNT(*) AS total FROM account_catalog
      WHERE level='detail' AND archived=0`).first()).total : undefined,
    accountCount: user.role === 'owner' ? (await stmt(db, 'SELECT COUNT(*) AS total FROM account_catalog WHERE archived=0').first()).total : undefined,
    user: { email: user.email, name: user.name, role: user.role }, target, today: dateText(new Date()),
    config: finance(user) ? activeConfig : {
      company: config[0].company, ceiling: config[0].ceiling,
      receipt_only_limit: config[0].receipt_only_limit, auto_cover_balance: config[0].auto_cover_balance,
    },
    categories: finance(user) ? categories : categories.filter(c => c.active).map(({ id, name, active }) => ({ id, name, active })),
    members: finance(user) ? members.map(member => ({ ...member, username: member.account_username ?? usernameFor(member.email) })) :
      members.map(({ email, name, role }) => ({ email, name, role })),
    detail: finance(user) ? detail[0]?.code ?? '' : '',
    expenses: expenses.map(expenseView), charges, covers, summary: summary[0],
  };
}

function expenseView(row) {
  return {
    ...row, invoices: undefined, payment_file: row.payment_file ? parse(row.payment_file) : null, invoice_files: parse(row.invoice_files),
    status: row.debt_reason ? (row.cover_flagged_total ? 'flagged' : 'debt') : row.cover_status || row.state,
  };
}

async function ledgerRoster(db) {
  const linked = await rows(stmt(db, `SELECT m.name,d.code FROM members m JOIN fund_details d ON d.custodian=m.email
    WHERE m.role IN ('owner','custodian') AND m.active=1`));
  const byCode = new Map(linked.map(person => [person.code, person.name]));
  return ledgerCustodians().map(entry => ({ ...entry, member: byCode.get(entry.code) ?? '' }));
}

async function history(db, user, query) {
  const target = await fund(db, user, query.get('fund'));
  const before = integer(query.get('before') ?? Number.MAX_SAFE_INTEGER, 'صفحه', 1, Number.MAX_SAFE_INTEGER);
  switch (query.get('kind')) {
    case 'expenses': return (await rows(stmt(db, `SELECT e.*,k.name AS category_name,c.status AS cover_status,
      json_extract(c.decisions,'$."'||e.seq||'"') AS debt_reason,c.flagged_total AS cover_flagged_total,
      (SELECT json_object('key',key,'name',name,'type',type) FROM attachments WHERE key=e.payment) AS payment_file,
      (SELECT json_group_array(json_object('key',a.key,'name',a.name,'type',a.type))
        FROM json_each(e.invoices) j JOIN attachments a ON a.key=j.value) AS invoice_files
      FROM expenses e JOIN categories k ON k.id=e.category LEFT JOIN covers c ON c.id=e.cover_id
      WHERE e.custodian=? AND e.seq<? ORDER BY e.seq DESC LIMIT 201`, target, before))).map(expenseView);
    case 'charges': return rows(stmt(db, 'SELECT seq,id,amount,date,method,reference,description,created FROM charges WHERE custodian=? AND seq<? ORDER BY seq DESC LIMIT 201', target, before));
    case 'covers': return rows(stmt(db, `SELECT seq,id,number,balance_at_close,status,total,debt_total,flagged_total,created,reviewed,reason,voucher_no,
      json_array_length(snapshot,'$.items') AS item_count FROM covers WHERE custodian=? AND seq<? ORDER BY seq DESC LIMIT 201`, target, before));
    default: missing();
  }
}

async function configure(db, user, input) {
  requireOwner(user);
  const company = input.company == null ? null : clean(input.company, 'نام مجموعه', 100, false);
  const limit = input.ceiling == null ? null : integer(input.ceiling, 'سقف ثبت', 0);
  const receiptOnly = input.receipt_only_limit == null ? null : integer(input.receipt_only_limit, 'سقف ثبت فقط با فیش', 0);
  const lowBalance = input.auto_cover_balance == null ? null : integer(input.auto_cover_balance, 'مانده بستن خودکار روکش', 0);
  const pettyCode = input.petty_code == null ? null : code(input.petty_code, 'کد معین تنخواه');
  const next = input.next_no == null ? null : integer(input.next_no, 'شماره بعدی سند', 1, 2147483647);
  await assertSepidarCodes(db, [{ level: 'subsidiary', code: pettyCode, label: 'معین تنخواه' }]);
  const result = await stmt(db, `UPDATE settings SET company=COALESCE(?,company),ceiling=COALESCE(?,ceiling),
    receipt_only_limit=COALESCE(?,receipt_only_limit),auto_cover_balance=COALESCE(?,auto_cover_balance),
    petty_code=COALESCE(?,petty_code),next_no=COALESCE(?,next_no)
    WHERE id=1 AND (COALESCE(?,ceiling)=0 OR COALESCE(?,receipt_only_limit)<COALESCE(?,ceiling))`,
  company, limit, receiptOnly, lowBalance, pettyCode, next, limit, receiptOnly, limit).run();
  if (!result.meta.changes) throw new ClientError('سقف ثبت فقط با فیش باید کمتر از سقف ثبت هر هزینه باشد.');
}

async function category(db, user, input) {
  requireOwner(user);
  const name = clean(input.name, 'نام دسته هزینه', 80);
  const account = code(input.code, 'کد معین هزینه');
  const detail = code(input.detail, 'کد تفصیلی هزینه');
  const active = input.active === false ? 0 : 1;
  const id = input.id ? clean(input.id, 'شناسه دسته', 45) : crypto.randomUUID();
  const saved = input.id ? await stmt(db, 'SELECT code,detail FROM categories WHERE id=?', id).first() : null;
  await assertSepidarCodes(db, [
    { level: 'subsidiary', code: account === saved?.code ? '' : account, label: 'معین هزینه' },
    { level: 'detail', code: detail === saved?.detail ? '' : detail, label: 'تفصیلی هزینه' },
  ]);
  await stmt(db, `INSERT INTO categories(id,name,code,detail,active) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,code=excluded.code,detail=excluded.detail,active=excluded.active`,
  id, name, account, detail, active).run();
}

async function member(env, user, input) {
  requireFinance(user);
  const db = env.DB;
  const name = clean(input.name, 'نام همکار', 80);
  const role = input.role === 'accountant' ? 'accountant' : 'custodian';
  if (role === 'accountant' && user.role !== 'owner') deny();
  if (!input.username) {
    if (user.role !== 'owner') throw new ClientError('نام کاربری تنخواه‌دار را وارد کنید.');
    const address = email(input.email);
    const found = await stmt(db, 'SELECT * FROM members WHERE email=?', address).first();
    const requested = await stmt(db, 'SELECT role FROM app_credentials WHERE email=?', address).first();
    if (requested && requested.role !== role) throw new ClientError('نقش همکار با درخواست ثبت‌نام او یکسان نیست.', 409);
    if (found?.role === 'owner') throw new ClientError('حساب مالک از این بخش قابل تغییر نیست.');
    if (found && found.role !== role) throw new ClientError('این ایمیل قبلاً با نقش دیگری ثبت شده است.', 409);
    await stmt(db, `INSERT INTO members(email,name,role) VALUES(?,?,?)
      ON CONFLICT(email) DO UPDATE SET name=excluded.name WHERE members.role=excluded.role`, address, name, role).run();
    return;
  }
  const username = clean(input.username, 'نام کاربری', 32).toLowerCase();
  if (!/^[a-z][a-z0-9._-]{2,31}$/.test(username)) {
    throw new ClientError('نام کاربری باید با حرف انگلیسی شروع شود و ۳ تا ۳۲ نویسه داشته باشد.');
  }
  const password = String(input.password ?? '');
  if ([...password].length < 8) throw new ClientError('رمز عبور باید حداقل ۸ نویسه باشد.');
  if (password !== input.confirm) throw new ClientError('تکرار رمز با رمز عبور یکسان نیست.');
  const address = username + '@zaryaal.app';
  const taken = await stmt(db, `SELECT 1 AS found FROM members WHERE email=?
    UNION ALL SELECT 1 FROM app_credentials WHERE username=? OR email=?`, address, username, address).first();
  if (taken) throw new ClientError('این نام کاربری قبلاً استفاده شده است.', 409);
  // اگر حسابدار کد تفصیلی را انتخاب نکند، تفصیلی رسمی دفاتر با نام شخص
  // به‌صورت خودکار پیدا و ثبت می‌شود.
  const detail = code(input.detail, 'کد تفصیلی تنخواه‌دار') || (await matchActiveLedgerDetail(db, name))?.code || '';
  if (detail) {
    await assertSepidarCodes(db, [{ level: 'detail', code: detail, label: 'تفصیلی تنخواه‌دار' }]);
    const linked = await stmt(db, 'SELECT custodian FROM fund_details WHERE code=?', detail).first();
    if (linked) throw new ClientError('این کد تفصیلی به تنخواه دیگری متصل شده است.', 409);
  }
  const center = code(input.center, 'کد مرکز هزینه');
  const centerName = clean(input.center_name, 'نام مرکز هزینه', 120, false);
  const centerId = center ? await ensureCostCenter(db, center, centerName) : null;
  const actor = 'zaryaal-account:' + username;
  const { salt, hash } = await credential(password, env.AUTH_PEPPER);
  const writes = [
    stmt(db, 'INSERT INTO members(email,name,actor_id,role) VALUES(?,?,?,?)', address, name, actor, role),
    stmt(db, `INSERT INTO app_credentials(email,actor_id,name,role,salt,password_hash,created,username)
      VALUES(?,?,?,?,?,?,?,?)`, address, actor, name, role, salt, hash, now(), username),
  ];
  if (detail) writes.push(stmt(db, `INSERT INTO fund_details(custodian,code) VALUES(?,?)
    ON CONFLICT(custodian) DO UPDATE SET code=excluded.code`, address, detail));
  if (centerId) writes.push(stmt(db, 'INSERT OR IGNORE INTO fund_centers(custodian,center) VALUES(?,?)', address, centerId));
  await db.batch(writes);
}

async function approveMember(db, user, input) {
  if (user.role !== 'owner') deny();
  const address = email(input.email);
  const role = input.role;
  if (!['accountant', 'custodian'].includes(role)) throw new ClientError('نقش همکار را انتخاب کنید.');
  const result = await db.batch([
    stmt(db, `UPDATE app_credentials SET role=? WHERE email=? AND NOT EXISTS(SELECT 1 FROM members WHERE email=?)`, role, address, address),
    stmt(db, `INSERT OR IGNORE INTO members(email,name,actor_id,role)
      SELECT email,name,actor_id,role FROM app_credentials WHERE email=?`, address),
  ]);
  if (result[0].meta.changes !== 1 || result[1].meta.changes !== 1) throw new ClientError('این درخواست قبلاً تعیین تکلیف شده است.', 409);
}

async function setDetail(env, user, input) {
  requireFinance(user);
  const db = env.DB;
  const target = await fund(db, user, input.fund);
  const account = code(input.code, 'کد تفصیلی تنخواه‌دار');
  const saved = await stmt(db, 'SELECT code FROM fund_details WHERE custodian=?', target).first();
  await assertSepidarCodes(db, [{ level: 'detail', code: account === saved?.code ? '' : account, label: 'تفصیلی تنخواه‌دار' }]);
  const linked = await stmt(db, `INSERT INTO fund_details(custodian,code)
    SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM fund_details WHERE code=? AND custodian<>?)
    ON CONFLICT(custodian) DO UPDATE SET code=excluded.code`, target, account, account, target).run();
  if (!linked.meta.changes) throw new ClientError('این کد تفصیلی به تنخواه دیگری متصل شده است.', 409);
}

async function charge(db, user, input) {
  requireFinance(user);
  const target = await fund(db, user, input.fund);
  if (target === user.email && user.role === 'accountant') throw new ClientError('ابتدا مدیر باید یک تنخواه‌دار فعال تعریف کند.', 409);
  const id = uuid(input.id);
  const amount = integer(input.amount, 'مبلغ شارژ');
  const day = date(input.date);
  const method = clean(input.method, 'روش پرداخت');
  if (!methods.has(method)) throw new ClientError('روش پرداخت را انتخاب کنید.');
  const description = clean(input.description, 'توضیحات', 250, false);
  const saved = await stmt(db, `INSERT INTO charges(id,custodian,amount,date,method,reference,description,actor,created)
    SELECT ?,email,?,?,?,?,?,?,? FROM members WHERE email=? AND active=1 ON CONFLICT(id) DO NOTHING`,
  id, amount, day, method, id, description, user.email, now(), target).run();
  if (!saved.meta.changes && !await stmt(db, 'SELECT id FROM charges WHERE id=? AND custodian=?', id, target).first()) {
    throw new ClientError('این تنخواه فعال نیست و شارژ جدید نمی‌پذیرد.', 409);
  }
}

const LIMIT = 4 * 1024 * 1024;
const allowedSignatures = [
  ['application/pdf', bytes => bytes.slice(0, 5).join() === '37,80,68,70,45'],
  ['image/jpeg', bytes => bytes.slice(0, 3).join() === '255,216,255'],
  ['image/png', bytes => bytes.slice(0, 8).join() === '137,80,78,71,13,10,26,10'],
  ['image/webp', bytes => bytes.slice(0, 4).join() === '82,73,70,70' && bytes.slice(8, 12).join() === '87,69,66,80'],
  ['image/heic', bytes => heifBrand(bytes, ['heic', 'heix', 'hevc', 'hevx'])],
  ['image/heif', bytes => heifBrand(bytes, ['mif1', 'msf1'])],
];

function heifBrand(bytes, brands) {
  const head = new TextDecoder('latin1').decode(bytes);
  if (head.slice(4, 8) !== 'ftyp') return false;
  const boxEnd = Math.min(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0), head.length);
  if (brands.includes(head.slice(8, 12))) return true;
  for (let i = 16; i + 4 <= boxEnd; i += 4) if (brands.includes(head.slice(i, i + 4))) return true;
  return false;
}

async function describeFile(file, label) {
  if (!(file instanceof File) || !file.size) throw new ClientError(label + ' را بارگذاری کنید.');
  if (file.size > LIMIT) throw new ClientError('حجم هر ضمیمه حداکثر ۴ مگابایت است.');
  const start = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const type = allowedSignatures.find(([, matches]) => matches(start))?.[0];
  if (!type) throw new ClientError('ضمیمه باید PDF یا تصویر JPG، PNG، WebP یا HEIC باشد.');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return { key: crypto.randomUUID(), name: file.name.replace(/[\u0000-\u001f\\/:]/g, '_').slice(0, 120) || label,
    type, bytes: file.size, sha: Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join(''), file };
}

async function expensedEvidence(db, old, form) {
  const chosenPayment = form.get('payment');
  const chosenInvoices = form.getAll('invoice').filter(file => file instanceof File && file.size);
  if (chosenInvoices.length > 3) throw new ClientError('حداکثر سه فاکتور برای هر هزینه بارگذاری کنید.');
  const payment = chosenPayment instanceof File && chosenPayment.size
    ? await describeFile(chosenPayment, 'مدرک پرداخت')
    : old ? await stmt(db, 'SELECT * FROM attachments WHERE key=?', old.payment).first() : null;
  const invoices = chosenInvoices.length
    ? await Promise.all(chosenInvoices.map(file => describeFile(file, 'فاکتور')))
    : old ? await rows(stmt(db, 'SELECT * FROM attachments WHERE key IN (SELECT value FROM json_each(?))', old.invoices)) : [];
  if (!payment) throw new ClientError('مدرک پرداخت را اضافه کنید.');
  const evidence = [payment, ...invoices];
  if (new Set(evidence.map(file => file.sha)).size !== evidence.length) {
    throw new ClientError('مدرک پرداخت و فاکتورها باید فایل‌های جداگانه باشند.');
  }
  return { payment, invoices, added: evidence.filter(file => file.file) };
}

async function expense(request, db, bucket, user) {
  requireExpenseEntry(user);
  const maxBody = LIMIT * 4 + 65536;
  if (Number(request.headers.get('content-length')) > maxBody) throw new ClientError('حجم ضمیمه‌ها بیش از حد مجاز است.', 413);
  const form = await request.formData();
  const target = await fund(db, user, form.get('fund'));
  const opId = uuid(form.get('id'));
  const existingId = form.get('existing');
  const old = existingId
    ? await stmt(db, 'SELECT * FROM expenses WHERE custodian=? AND id=?', target, uuid(existingId)).first()
    : null;
  if (existingId && !old) missing();
  if (old && old.actor !== user.email && user.role !== 'owner') deny();
  if (old?.last_operation === opId || (!old && await stmt(db, 'SELECT id FROM expenses WHERE id=? AND custodian=?', opId, target).first())) {
    return expenseReceipt(db, old?.id ?? opId, target, opId);
  }
  if (old && (old.cover_id || old.state === 'void')) throw new ClientError('این هزینه در حال حاضر قابل ویرایش نیست.', 409);
  const rev = old ? integer(form.get('rev'), 'نسخه هزینه', 1, 1e8) : null;
  if (old && rev !== old.rev) throw new ClientError('این هزینه تغییر کرده است. صفحه را تازه کنید.', 409);
  const amount = integer(form.get('amount'), 'مبلغ هزینه');
  const day = date(form.get('date'));
  const category = clean(form.get('category'), 'دسته هزینه');
  const method = clean(form.get('method'), 'روش پرداخت');
  if (!methods.has(method)) throw new ClientError('روش پرداخت را انتخاب کنید.');
  const description = clean(form.get('description'), 'شرح هزینه', 220);
  // Allocation belongs to accounting review. Keep the recorded value on old expenses.
  if (form.get('center')) {
    if (!finance(user)) deny();
    throw new ClientError('مرکز هزینه را هنگام بررسی روکش تعیین کنید.');
  }
  const reference = '';
  const actor = form.get('mode') === 'custodian' ? false : finance(user);
  const current = await stmt(db, 'SELECT ceiling,receipt_only_limit FROM settings WHERE id=1').first();
  if (!actor && (current.ceiling === 0 || amount >= current.ceiling)) {
    throw new ClientError(current.ceiling ? 'مبلغ باید کمتر از سقف ثبت تنخواه‌دار باشد.' : 'ابتدا مدیر باید سقف ثبت هزینه را تعیین کند.');
  }
  const available = await stmt(db, 'SELECT id FROM categories WHERE id=? AND (active=1 OR id=?)', category, old?.category ?? '').first();
  if (!available) throw new ClientError('دسته هزینه غیرفعال است.');
  const evidence = await expensedEvidence(db, old, form);
  const hasInvoice = evidence.invoices.length > 0;
  const previousWaiver = user.role === 'owner' && old?.invoice_waiver_limit != null &&
    amount <= old.invoice_waiver_limit ? old.invoice_waiver_limit : null;
  if (!hasInvoice && previousWaiver === null && (actor || amount > current.receipt_only_limit)) {
    throw new ClientError('برای این مبلغ فاکتور یا پیش‌فاکتور تأییدشده را هم اضافه کنید.');
  }
  const staged = [];
  try {
    for (const f of evidence.added) {
      await bucket.put(f.key, f.file, { httpMetadata: { contentType: f.type } });
      staged.push(f.key);
    }
    const updated = now();
    const fileArgs = [evidence.payment.key, JSON.stringify(evidence.invoices.map(f => f.key))];
    const evidenceStmts = evidence.added.map(f => stmt(db, 'INSERT INTO attachments(key,custodian,name,type,bytes,sha) VALUES(?,?,?,?,?,?)',
      f.key, target, f.name, f.type, f.bytes, f.sha));
    const expenseId = old?.id ?? opId;
    const write = old
      ? stmt(db, `UPDATE expenses SET amount=?,date=?,category=?,description=?,method=?,reference=?,payment=?,invoices=?,
          updated=?,last_operation=?,state='ready',rev=rev+1,
          invoice_waiver_limit=CASE WHEN ?=1 THEN NULL ELSE COALESCE(?,(SELECT receipt_only_limit FROM settings WHERE id=1)) END
          WHERE id=? AND custodian=? AND actor=? AND rev=? AND cover_id IS NULL AND state<>'void'
          AND (?=1 OR ?<(SELECT ceiling FROM settings WHERE id=1))
          AND (?=1 OR ? IS NOT NULL OR (?=0 AND ?<=(SELECT receipt_only_limit FROM settings WHERE id=1)))
          AND EXISTS(SELECT 1 FROM categories WHERE id=? AND (active=1 OR id=?))`,
        amount, day, category, description, method, reference, ...fileArgs, updated, opId, Number(hasInvoice), previousWaiver,
        expenseId, target, old.actor, rev, Number(actor), amount, Number(hasInvoice), previousWaiver, Number(actor), amount, category, old.category)
      : stmt(db, `INSERT INTO expenses(id,custodian,amount,date,category,description,method,reference,payment,invoices,
          actor,created,updated,last_operation,invoice_waiver_limit)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,CASE WHEN ?=1 THEN NULL ELSE (SELECT receipt_only_limit FROM settings WHERE id=1) END
          WHERE (?=1 OR ?<(SELECT ceiling FROM settings WHERE id=1))
          AND (?=1 OR (?=0 AND ?<=(SELECT receipt_only_limit FROM settings WHERE id=1)))
          AND EXISTS(SELECT 1 FROM categories WHERE id=? AND active=1) ON CONFLICT(id) DO NOTHING`,
        opId, target, amount, day, category, description, method, reference, ...fileArgs, user.email, updated, updated, opId,
        Number(hasInvoice), Number(actor), amount, Number(hasInvoice), Number(actor), amount, category);
    const queries = [...evidenceStmts, write, ...coverWrites(db, {
      id: crypto.randomUUID(), target, actor: user.email, created: updated, expenseId, operation: opId,
    })];
    // A no-op from a concurrent change also removes newly staged metadata in this transaction.
    if (staged.length) {
      queries.push(stmt(db, `DELETE FROM attachments WHERE key IN (SELECT value FROM json_each(?))
        AND NOT EXISTS(SELECT 1 FROM expenses e WHERE e.id=? AND e.payment=?
          AND e.invoices=? AND e.updated=?)`, JSON.stringify(staged), old?.id ?? opId, ...fileArgs, updated));
    }
    const result = await db.batch(queries);
    if (result[evidenceStmts.length].meta.changes !== 1) {
      const alreadySaved = await stmt(db, 'SELECT id FROM expenses WHERE id=? AND custodian=? AND last_operation=?',
        expenseId, target, opId).first();
      if (alreadySaved) {
        if (staged.length) await bucket.delete(staged).catch(() => {});
        return expenseReceipt(db, expenseId, target, opId);
      }
      throw new ClientError('سقف، دسته یا وضعیت هزینه تغییر کرده است. صفحه را تازه کنید.', 409);
    }
  } catch (error) {
    if (staged.length) {
      // An ambiguous database response may still have committed successfully.
      const attached = await rows(stmt(db, 'SELECT key FROM attachments WHERE key IN (SELECT value FROM json_each(?))', JSON.stringify(staged))).catch(() => null);
      if (attached) {
        const inUse = new Set(attached.map(f => f.key));
        const unused = staged.filter(key => !inUse.has(key));
        if (unused.length) await bucket.delete(unused).catch(() => {});
      }
    }
    throw error;
  }
  return expenseReceipt(db, old?.id ?? opId, target, opId);
}

async function expenseReceipt(db, id, target, operation) {
  const closed = await rows(stmt(db, 'SELECT id,number FROM covers WHERE custodian=? AND batch_id=? ORDER BY number', target, operation));
  return { ok: true, id, closed };
}

async function voidExpense(db, user, input) {
  requireExpenseEntry(user);
  const target = await fund(db, user, input.fund);
  const outcome = await stmt(db, `UPDATE expenses SET state='void',rev=rev+1,updated=?
    WHERE id=? AND custodian=? AND actor=? AND cover_id IS NULL AND state<>'void' AND rev=?`,
  now(), uuid(input.id), target, user.email, integer(input.rev, 'نسخه هزینه', 1, 1e8)).run();
  if (outcome.meta.changes !== 1) throw new ClientError('این هزینه دیگر قابل لغو نیست.', 409);
}

async function submitCover(db, user, input) {
  requireExpenseEntry(user);
  const target = await fund(db, user, input.fund);
  const id = uuid(input.id);
  const selected = Array.isArray(input.expenses) ? [...new Set(input.expenses.map(uuid))] : [];
  if (!selected.length || selected.length > 25) throw new ClientError('برای هر روکش ۱ تا ۲۵ هزینه آماده را انتخاب کنید.');
  const result = await db.batch(coverWrites(db, { id, target, actor: user.email, created: now(), selected }));
  if (result[0].meta.changes === 1 && result[1].meta.changes === selected.length) return id;
  if (!result[0].meta.changes && await stmt(db, 'SELECT id FROM covers WHERE id=? AND custodian=?', id, target).first()) return id;
  throw new ClientError('وضعیت بعضی ردیف‌ها تغییر کرده است. فهرست هزینه‌ها را تازه کنید.', 409);
}

async function getCover(db, user, id) {
  const cover = await stmt(db, `SELECT c.*,m.name AS reviewer_name
    FROM covers c LEFT JOIN members m ON m.email=c.reviewer WHERE c.id=?`, uuid(id)).first();
  if (!cover || (!finance(user) && cover.custodian !== user.email)) missing();
  cover.snapshot = parse(cover.snapshot);
  cover.decisions = parse(cover.decisions);
  cover.snapshot.items.sort((a, b) => a.seq - b.seq);
  return cover;
}

async function voucherAccounts(db, cover, items = cover.snapshot.items) {
  const [settings, fundDetail, categories] = await db.batch([
    stmt(db, 'SELECT petty_code,next_no FROM settings WHERE id=1'),
    stmt(db, 'SELECT code FROM fund_details WHERE custodian=?', cover.custodian),
    stmt(db, 'SELECT id,name,code,detail FROM categories WHERE id IN (SELECT value FROM json_each(?))',
      JSON.stringify([...new Set(items.map(item => item.category))])),
  ]);
  return {
    ...settings.results[0],
    custodian_code: fundDetail.results[0]?.code ?? '',
    categories: categories.results,
    centers: await reviewCenters(db, cover.custodian),
  };
}

function voucherLines(cover, items, fundAccount, expenseAccounts, centers) {
  const lines = items.map(item => {
    const account = expenseAccounts.get(item.seq);
    const center = centers.get(item.seq)?.code ?? item.center_code;
    return {
      code: account.code, detail: account.detail, debit: item.amount, credit: 0,
      description: item.description + (center ? ' | مرکز هزینه ' + center : ''),
      reference: item.reference,
    };
  });
  lines.push({
    ...fundAccount, debit: 0, credit: lines.reduce((sum, line) => sum + line.debit, 0),
    description: 'هزینه‌های روکش تنخواه ' + (cover.number ?? cover.seq), reference: '',
  });
  return lines;
}

async function suggestedVoucher(db, cover, settings) {
  const candidates = [settings.petty_code, settings.custodian_code, ...settings.categories.flatMap(entry => [entry.code, entry.detail])];
  const valid = await rows(stmt(db, `SELECT level,code FROM account_catalog
    WHERE archived=0 AND code IN (SELECT value FROM json_each(?))`, JSON.stringify([...new Set(candidates.filter(Boolean))])));
  const active = new Set(valid.map(entry => entry.level + ':' + entry.code));
  const issues = new Set();
  const known = (level, value, label, required = true) => {
    if (!value && !required) return '';
    if (active.has(level + ':' + value)) return value;
    issues.add(label);
    return '';
  };
  const fundAccount = {
    code: known('subsidiary', settings.petty_code, 'حساب معین تنخواه'),
    detail: known('detail', settings.custodian_code, 'تفصیلی صاحب تنخواه'),
  };
  const mapped = new Map(settings.categories.map(entry => [entry.id, entry]));
  const expenseAccounts = new Map();
  const centers = new Map();
  for (const item of cover.snapshot.items) {
    const account = mapped.get(item.category);
    const title = item.category === 'other' ? item.description : item.category_name;
    expenseAccounts.set(item.seq, {
      code: known('subsidiary', account?.code, 'معین «' + title + '»'),
      detail: known('detail', account?.detail, 'تفصیلی «' + title + '»', false),
    });
    if (item.center_code) continue;
    if (settings.centers.length === 1) centers.set(item.seq, settings.centers[0]);
    if (settings.centers.length > 1) issues.add('مرکز هزینهٔ «' + item.description + '»');
  }
  return { lines: voucherLines(cover, cover.snapshot.items, fundAccount, expenseAccounts, centers), issues: [...issues] };
}

async function review(db, user, input) {
  requireFinance(user);
  const cover = await getCover(db, user, input.id);
  if (cover.status !== 'submitted') {
    if (cover.status === input.action && cover.reviewer === user.email) return Boolean(cover.voucher);
    throw new ClientError('این روکش قبلاً بررسی شده است.', 409);
  }
  const reviewed = now();
  if (input.action === 'returned') {
    const reason = clean(input.reason, 'دلیل برگشت', 250);
    const result = await db.batch([
      stmt(db, `UPDATE covers SET status='returned',reason=?,reviewed=?,reviewer=?
        WHERE id=? AND status='submitted'`, reason, reviewed, user.email, cover.id),
      stmt(db, `UPDATE expenses SET state='correct',cover_id=NULL,rev=rev+1,updated=?
        WHERE cover_id=? AND EXISTS(SELECT 1 FROM covers WHERE id=? AND status='returned')`, reviewed, cover.id, cover.id),
    ]);
    if (result[0].meta.changes !== 1) throw new ClientError('هم‌زمان روکش دیگری بررسی شد. صفحه را تازه کنید.', 409);
    return;
  }
  if (input.action !== 'approved') throw new ClientError('عملیات بررسی را انتخاب کنید.');
  const items = cover.snapshot.items;
  const decisions = reviewDecisions(input, items);
  const accepted = items.filter(item => !decisions[item.seq]);
  const acceptedTotal = accepted.reduce((sum, item) => sum + item.amount, 0);
  const flaggedTotal = cover.total - acceptedTotal;
  const finalized = JSON.stringify(decisions);
  if (!accepted.length) {
    const result = await stmt(db, `UPDATE covers SET status='approved',reviewer=?,reviewed=?,flagged_total=?,decisions=?
      WHERE id=? AND status='submitted'`, user.email, reviewed, flaggedTotal, finalized, cover.id).run();
    if (!result.meta.changes) throw new ClientError('این روکش هم‌زمان بررسی شده است. صفحه را تازه کنید.', 409);
    return;
  }
  const voucherNo = integer(input.number, 'شماره سند سپیدار', 1, 2147483647);
  const voucherDate = date(input.date);
  if (accepted.some(item => item.date > voucherDate)) throw new ClientError('تاریخ سند باید برابر یا بعد از آخرین هزینه پذیرفته‌شده باشد.');
  const saved = await voucherAccounts(db, cover, accepted);
  const supplied = input.sepidar ?? {};
  const remember = user.role === 'owner' && supplied.remember === true;
  const assigned = allocateCenters(saved.centers, accepted, input.cost_centers);
  const accountByRow = supplied.rows ?? {};
  if (!accountByRow || typeof accountByRow !== 'object' || Array.isArray(accountByRow) ||
    Object.keys(accountByRow).some(seq => !accepted.some(item => String(item.seq) === seq))) {
    throw new ClientError('فهرست حساب‌های هزینه با ردیف‌های پذیرفته‌شده سازگار نیست.');
  }
  const pettyCode = code(supplied.petty_code ?? saved.petty_code, 'معین تنخواه');
  const pettyDetail = code(supplied.custodian_code ?? saved.custodian_code, 'تفصیلی صاحب تنخواه');
  if (!pettyCode) throw new ClientError('معین تنخواه را در بخش حساب‌های سپیدار انتخاب کنید.');
  if (!pettyDetail) throw new ClientError('تفصیلی صاحب تنخواه را در بخش حساب‌های سپیدار انتخاب کنید.');
  const categoryChanges = [];
  const mappings = new Map(saved.categories.map(entry => {
    const change = Object.hasOwn(supplied.categories ?? {}, entry.id) ? supplied.categories[entry.id] : null;
    const account = code(change?.code ?? entry.code, 'معین دستهٔ ' + entry.name);
    const detail = code(change?.detail ?? entry.detail, 'تفصیلی دستهٔ ' + entry.name);
    if (account !== entry.code || detail !== entry.detail) categoryChanges.push({ id: entry.id, code: account, detail });
    return [entry.id, { code: account, detail }];
  }));
  const usedCodes = [
    { level: 'subsidiary', code: pettyCode, label: 'معین تنخواه' },
    { level: 'detail', code: pettyDetail, label: 'تفصیلی صاحب تنخواه' },
  ];
  const expenseAccounts = new Map();
  for (const item of accepted) {
    const chosen = accountByRow[item.seq];
    const fallback = mappings.get(item.category);
    const entry = {
      code: code(chosen?.code ?? fallback?.code, 'معین هزینه'),
      detail: code(chosen?.detail ?? fallback?.detail, 'تفصیلی هزینه'),
    };
    if (!entry.code) throw new ClientError('معین «' + item.category_name + '» را در بخش حساب‌های سپیدار انتخاب کنید.');
    usedCodes.push({ level: 'subsidiary', code: entry.code, label: 'معین دستهٔ ' + item.category_name },
      { level: 'detail', code: entry.detail, label: 'تفصیلی دستهٔ ' + item.category_name });
    expenseAccounts.set(item.seq, entry);
  }
  await assertSepidarCodes(db, usedCodes);
  const voucher = JSON.stringify(voucherLines(cover, accepted, { code: pettyCode, detail: pettyDetail }, expenseAccounts, assigned));
  const allocations = JSON.stringify([...assigned].map(([seq, center]) => ({ seq, ...center })));
  const snapshot = JSON.stringify({ ...cover.snapshot, items: items.map(item => {
    const center = assigned.get(item.seq);
    if (!center) return item;
    return {
      ...item, center_code: center.code, center_name: center.name,
      ...(item.center_code && item.center_code !== center.code ?
        { recorded_center: { code: item.center_code, name: item.center_name } } : {}),
    };
  }) });
  const savedCover = "EXISTS(SELECT 1 FROM covers WHERE id=? AND status='approved' AND reviewer=? AND reviewed=? AND voucher_no=? AND voucher=?)";
  const proof = [cover.id, user.email, reviewed, voucherNo, voucher];
  const writes = [
    stmt(db, `UPDATE covers SET status='approved',reviewer=?,reviewed=?,voucher_no=?,voucher_date=?,voucher=?,flagged_total=?,decisions=?,snapshot=?
      WHERE id=? AND status='submitted' AND NOT EXISTS(
        SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
          SELECT 1 FROM cost_centers c WHERE c.id=json_extract(j.value,'$.id') AND c.active=1
          AND c.code=json_extract(j.value,'$.code') AND c.name=json_extract(j.value,'$.name')
          AND (EXISTS(SELECT 1 FROM fund_centers f WHERE f.custodian=? AND f.center=c.id)
            OR NOT EXISTS(SELECT 1 FROM fund_centers f JOIN cost_centers fc ON fc.id=f.center AND fc.active=1 WHERE f.custodian=?))
        )
      )`, user.email, reviewed, voucherNo, voucherDate, voucher, flaggedTotal, finalized, snapshot, cover.id,
    allocations, cover.custodian, cover.custodian),
    stmt(db, `UPDATE settings SET next_no=MAX(next_no,?) WHERE id=1 AND ` + savedCover, voucherNo + 1, ...proof),
  ];
  if (assigned.size) {
    writes.push(stmt(db, `UPDATE expenses AS e SET center=json_extract(j.value,'$.id'),
      center_code=json_extract(j.value,'$.code'),center_name=json_extract(j.value,'$.name')
      FROM json_each(?) j WHERE e.seq=json_extract(j.value,'$.seq') AND e.cover_id=? AND ` + savedCover,
    allocations, cover.id, ...proof));
  }
  if (remember && pettyCode !== saved.petty_code) {
    writes.push(stmt(db, 'UPDATE settings SET petty_code=? WHERE id=1 AND petty_code=? AND ' + savedCover,
      pettyCode, saved.petty_code, ...proof));
  }
  if (remember && pettyDetail !== saved.custodian_code) {
    writes.push(stmt(db, `INSERT INTO fund_details(custodian,code) SELECT ?,? WHERE ` + savedCover +
      ' ON CONFLICT(custodian) DO UPDATE SET code=excluded.code WHERE fund_details.code=?',
    cover.custodian, pettyDetail, ...proof, saved.custodian_code));
  }
  const original = new Map(saved.categories.map(entry => [entry.id, entry]));
  for (const mapping of remember ? categoryChanges : []) {
    const before = original.get(mapping.id);
    writes.push(stmt(db, 'UPDATE categories SET code=?,detail=? WHERE id=? AND code=? AND detail=? AND ' + savedCover,
      mapping.code, mapping.detail, mapping.id, before.code, before.detail, ...proof));
  }
  const result = await db.batch(writes);
  if (result[0].meta.changes !== 1) throw new ClientError('مرکز هزینه یا وضعیت روکش تغییر کرده است. بررسی را دوباره باز کنید.', 409);
  return true;
}

async function api(request, env, url) {
  if (!env.DB || !env.BUCKET) throw new ClientError('پایگاه داده یا بایگانی فایل هنوز در دسترس نیست.', 503);
  const db = env.DB;
  const path = url.pathname;
  if (request.method === 'POST') {
    const origin = request.headers.get('origin');
    if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && origin !== url.origin)) deny();
  }
  if (path.startsWith('/api/auth/')) {
    const { cookie, ...result } = await authRoute(request, env, path);
    return json(result, 200, cookie ? { 'Set-Cookie': cookie } : {});
  }
  const user = await signedInMember(request, env);
  if (finance(user) && (path === '/api/state' || path.startsWith('/api/catalog'))) await ensureDefaultCatalog(env);
  if (request.method === 'GET') {
    if (path === '/api/state') return json(await state(env, user, url.searchParams.get('fund')));
    if (path === '/api/admin/records') return json(await adminList(db, user, url.searchParams));
    if (path === '/api/catalog') {
      requireFinance(user);
      return json(await catalog(db, url.searchParams.has('all')));
    }
    const historyMatch = path.match(/^\/api\/expense-revisions\/([^/]+)$/);
    if (historyMatch) {
      const expenseId = uuid(historyMatch[1]);
      const owner = await stmt(db, 'SELECT custodian FROM expenses WHERE id=?', expenseId).first();
      if (!owner || (!finance(user) && owner.custodian !== user.email)) missing();
      const versions = await rows(stmt(db, `SELECT rev,saved_at,actor,snapshot FROM expense_revisions WHERE expense=? ORDER BY rev DESC LIMIT 100`, expenseId));
      return json(versions.map(v => ({ ...v, snapshot: parse(v.snapshot) })));
    }
    if (path === '/api/exceptions') {
      const target = finance(user) && url.searchParams.has('all') ? null : await fund(db, user, url.searchParams.get('fund'));
      return json(await exceptions(db, target));
    }
    if (path === '/api/history') return json(await history(db, user, url.searchParams));
    if (path.startsWith('/api/file/')) {
      const metadata = await stmt(db, 'SELECT * FROM attachments WHERE key=?', uuid(path.split('/')[3])).first();
      if (!metadata || (!finance(user) && metadata.custodian !== user.email)) missing();
      return sendFile(env.BUCKET, metadata, url.searchParams.has('download'));
    }
    const match = path.match(/^\/api\/cover\/([^/]+)(?:\/(print|bundle|xls))?$/);
    if (!match) missing();
    const cover = await getCover(db, user, match[1]);
    if (match[2] === 'print') return html(coverPage(cover));
    if (match[2] === 'bundle') return downloadBundle(cover, env.BUCKET);
    if (match[2] === 'xls') {
      requireFinance(user);
      if (cover.status !== 'approved') throw new ClientError('خروجی سپیدار پس از تأیید حسابدار آماده می‌شود.', 409);
      if (!cover.voucher) throw new ClientError('این روکش ردیف پذیرفته‌شده برای سند سپیدار ندارد.', 409);
      return voucherFile(cover);
    }
    if (finance(user)) {
      if (cover.status === 'submitted') {
        cover.sepidar = await voucherAccounts(db, cover);
        cover.posting = await suggestedVoucher(db, cover, cover.sepidar);
      } else if (cover.voucher) {
        cover.posting = { lines: parse(cover.voucher), issues: [] };
      }
    }
    delete cover.voucher;
    return json(cover);
  }
  if (request.method !== 'POST') return json({ error: 'روش درخواست مجاز نیست.' }, 405);

  if (path === '/api/expense') {
    return json(await expense(request, db, env.BUCKET, user));
  }
  if (path === '/api/admin/withdrawal-evidence') {
    if (user.role !== 'owner') deny();
    if (Number(request.headers.get('content-length')) > LIMIT + 65536) throw new ClientError('حجم فیش بیش از حد مجاز است.', 413);
    const form = await request.formData();
    const payment = await describeFile(form.get('payment'), 'فیش برداشت');
    const input = { ...Object.fromEntries(form), section: 'withdrawals', operation: 'edit' };
    return json(await adminChange(env, user, input, payment));
  }
  if (path === '/api/catalog') {
    // حسابدار فایل سپیدار را وارد می‌کند تا از این مرحله کدگذاری در همین برنامه انجام شود؛
    // حساب کل همچنان در اختیار مدیر است و ردیف‌های کلِ فایل رد می‌شوند.
    requireFinance(user);
    if (Number(request.headers.get('content-length')) > 1500000) throw new ClientError('حجم فهرست کدها بیش از حد مجاز است.', 413);
    const body = await request.text();
    if (body.length > 1500000) throw new ClientError('حجم فهرست کدها بیش از حد مجاز است.', 413);
    const saved = await saveCatalog(db, parse(body),
      user.role === 'owner' ? {} : { levels: ['subsidiary', 'detail'] });
    // پس از ورود فایل، مراکز هزینه از عنوان‌های سپیدار و تفصیلی تنخواه‌داران از نام‌ها ساخته می‌شوند.
    await seedLedgerCenters(db);
    await autoLinkLedgerDetails(db);
    return json(saved);
  }
  if (path === '/api/withdrawal') {
    if (user.role === 'accountant') deny();
    if (Number(request.headers.get('content-length')) > LIMIT + 65536) throw new ClientError('حجم فیش بیش از حد مجاز است.', 413);
    const form = await request.formData();
    const input = {
      id: uuid(form.get('id')),
      amount: integer(form.get('amount'), 'مبلغ برداشت'),
      day: date(form.get('date')),
      reference: '',
      description: clean(form.get('description'), 'شرح برداشت', 220),
    };
    const payment = await describeFile(form.get('payment'), 'فیش برداشت');
    await saveWithdrawal(db, env.BUCKET, user.email, input, payment);
    return json({ ok: true });
  }
  if (Number(request.headers.get('content-length')) > 65536) throw new ClientError('حجم درخواست بیش از حد مجاز است.', 413);
  const input = await request.json();
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ClientError('محتوای درخواست معتبر نیست.');
  switch (path) {
    case '/api/centers': requireOwner(user); await costCenters(db, input); break;
    case '/api/centers/assign': requireOwner(user); await assignCenters(db, await fund(db, user, input.fund), input.centers); break;
    case '/api/catalog/account': {
      requireFinance(user);
      if (user.role !== 'owner' && !['subsidiary', 'detail'].includes(input.level)) deny();
      await manageCatalog(db, input);
      break;
    }
    case '/api/withdrawal/return': requireFinance(user); await confirmReturn(db, await fund(db, user, input.fund), user, input); break;
    case '/api/settings': await configure(db, user, input); break;
    case '/api/admin/records': return json(await adminChange(env, user, input));
    case '/api/category': await category(db, user, input); break;
    case '/api/member': await member(env, user, input); break;
    case '/api/member/approve': await approveMember(db, user, input); break;
    case '/api/detail': await setDetail(env, user, input); break;
    case '/api/charge': await charge(db, user, input); break;
    case '/api/void': await voidExpense(db, user, input); break;
    case '/api/review': {
      const issued = await review(db, user, input);
      return json({ ok: true, ...(issued ? { xls_url: '/api/cover/' + input.id + '/xls' } : {}) });
    }
    case '/api/cover': return json({ id: await submitCover(db, user, input) });
    default: missing();
  }
  return json({ ok: true });
}

function html(body) {
  return new Response(body, { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
  } });
}

function fail(error) {
  if (error instanceof ClientError) return json({ error: error.message }, error.status);
  const message = String(error.cause ?? '') + ' ' + String(error.message ?? '');
  if (message.includes('withdrawal_reference_in_use') || message.includes('personal_withdrawals.custodian')) {
    return json({ error: 'این شماره پیگیری یک بار برای همین تنخواه ثبت شده است.' }, 409);
  }
  if (message.includes('fund_balance')) return json({ error: 'مبلغ هزینه از مانده قابل مصرف بیشتر است.' }, 409);
  if (message.includes('charges.custodian') || message.includes('expenses.custodian') || message.includes('expense_unique_ref')) {
    return json({ error: 'این شماره پیگیری برای همین تنخواه و روش پرداخت قبلاً ثبت شده است.' }, 409);
  }
  if (message.includes('covers.voucher_no')) return json({ error: 'این شماره سند قبلاً استفاده شده است.' }, 409);
  if (message.includes('categories.name')) return json({ error: 'دسته‌ای با همین نام وجود دارد.' }, 409);
  if (message.includes('covers_fund_number')) return json({ error: 'شماره روکش هم‌زمان توسط درخواست دیگری گرفته شد. صفحه را تازه کنید.' }, 409);
  if (message.includes('members_one_owner')) return json({ error: 'یک مالک قبلاً برای این برنامه ثبت شده است.' }, 409);
  if (message.includes('UNIQUE constraint failed')) return json({ error: 'این مقدار قبلاً ثبت شده است. صفحه را تازه کنید.' }, 409);
  if (message.includes('CHECK constraint failed')) return json({ error: 'مقادیر واردشده با قواعد ثبت سازگار نیست. صفحه را تازه کنید.' }, 400);
  if (error instanceof SyntaxError) return json({ error: 'محتوای درخواست معتبر نیست.' }, 400);
  console.error(error.name, error.message);
  return json({ error: 'ذخیره یا دریافت اطلاعات موفق نبود. دوباره تلاش کنید.' }, 500);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        const response = await api(request, env, url);
        if (request.method === 'POST' && response.ok && url.pathname !== '/api/auth/logout') {
          await syncSheets(env).catch(error => console.error('Sheets sync:', error.message));
        }
        return response;
      } catch (error) { return fail(error); }
    }
    const asset = assets[url.pathname];
    if (!asset || request.method !== 'GET') return new Response('پیدا نشد', { status: 404 });
    if (url.pathname === '/') {
      if (env.DB) {
        await provisionFixedUsers(env).catch(error => console.error('Account setup:', error.name));
        await seedLedger(env).catch(error => console.error('Ledger seed:', error.name));
      }
      return html(asset.body);
    }
    return new Response(asset.binary ? Uint8Array.from(atob(asset.body), char => char.charCodeAt(0)) : asset.body, { headers: {
      'Content-Type': asset.type, 'Cache-Control': asset.binary ? 'public, max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff',
    } });
  },
};
