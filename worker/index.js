import assets from './assets.js';
import { ClientError, clean, code, date, dateText, deny, digits, email, integer, missing, now, parse, rows, stmt, uuid } from './common.js';
import { authRoute, signedInMember } from './auth.js';
import { coverPage, downloadBundle, sendFile, voucherFile } from './outputs.js';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
const finance = user => user.role !== 'custodian';
const requireFinance = user => { if (!finance(user)) deny(); };
const methods = new Set(['transfer', 'paper', 'cash', 'card']);

async function fund(db, user, address) {
  if (!address || address === user.email) return user.email;
  requireFinance(user);
  const selected = await stmt(db, `SELECT email FROM members WHERE email=? AND role IN ('owner','custodian')`, address).first();
  if (!selected) missing();
  return selected.email;
}

async function state(db, user, address) {
  const target = await fund(db, user, address);
  const results = await db.batch([
    stmt(db, 'SELECT * FROM settings WHERE id=1'),
    stmt(db, 'SELECT id,name,code,detail,active FROM categories ORDER BY rowid'),
    stmt(db, 'SELECT email,name,role FROM members WHERE (role IN (\'owner\',\'custodian\') OR ?=1) AND (?=1 OR email=?) ORDER BY name', Number(user.role === 'owner'), Number(finance(user)), user.email),
    stmt(db, 'SELECT code FROM fund_details WHERE custodian=?', target),
    stmt(db, `SELECT e.*, k.name AS category_name, c.status AS cover_status,
      (SELECT json_object('key',key,'name',name,'type',type) FROM attachments WHERE key=e.payment) AS payment_file,
      (SELECT json_group_array(json_object('key',a.key,'name',a.name,'type',a.type))
        FROM json_each(e.invoices) j JOIN attachments a ON a.key=j.value) AS invoice_files
      FROM expenses e JOIN categories k ON k.id=e.category LEFT JOIN covers c ON c.id=e.cover_id
      WHERE e.custodian=? ORDER BY e.seq DESC LIMIT 201`, target),
    stmt(db, 'SELECT seq,id,amount,date,method,reference,description,created FROM charges WHERE custodian=? ORDER BY seq DESC LIMIT 201', target),
    stmt(db, 'SELECT seq,id,status,total,created,reviewed,reason,voucher_no,json_array_length(snapshot,\'$.items\') AS item_count FROM covers WHERE custodian=? ORDER BY seq DESC LIMIT 201', target),
    stmt(db, `SELECT
      (SELECT COALESCE(SUM(amount),0) FROM charges WHERE custodian=?) AS charged,
      COALESCE(SUM(CASE WHEN e.state<>'void' THEN e.amount ELSE 0 END),0) AS spent,
      COALESCE(SUM(CASE WHEN c.status='approved' THEN e.amount ELSE 0 END),0) AS approved,
      COALESCE(SUM(CASE WHEN e.state='ready' AND e.cover_id IS NULL THEN 1 ELSE 0 END),0) AS ready,
      (SELECT COUNT(*) FROM covers WHERE status='submitted' AND custodian=?) AS pending
      FROM expenses e LEFT JOIN covers c ON c.id=e.cover_id WHERE e.custodian=?`, target, target, target),
  ]);
  const [config, categories, members, detail, expenses, charges, covers, summary] = results.map(r => r.results);
  const requests = user.role === 'owner' ? await rows(stmt(db, `SELECT c.email,c.name,c.role FROM app_credentials c
    WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.email=c.email)
    ORDER BY c.created LIMIT 100`)) : [];
  return {
    requests,
    user: { email: user.email, name: user.name, role: user.role }, target, today: dateText(new Date()),
    config: finance(user) ? config[0] : { company: config[0].company, ceiling: config[0].ceiling },
    categories: finance(user) ? categories : categories.filter(c => c.active).map(({ id, name, active }) => ({ id, name, active })),
    members, detail: finance(user) ? detail[0]?.code ?? '' : '',
    expenses: expenses.map(expenseView), charges, covers, summary: summary[0],
  };
}

function expenseView(row) {
  return {
    ...row, invoices: undefined, payment_file: row.payment_file ? parse(row.payment_file) : null, invoice_files: parse(row.invoice_files),
    status: row.cover_status || row.state,
  };
}

async function history(db, user, query) {
  const target = await fund(db, user, query.get('fund'));
  const before = integer(query.get('before'), 'صفحه', 1, Number.MAX_SAFE_INTEGER);
  switch (query.get('kind')) {
    case 'expenses': return (await rows(stmt(db, `SELECT e.*,k.name AS category_name,c.status AS cover_status,
      (SELECT json_object('key',key,'name',name,'type',type) FROM attachments WHERE key=e.payment) AS payment_file,
      (SELECT json_group_array(json_object('key',a.key,'name',a.name,'type',a.type))
        FROM json_each(e.invoices) j JOIN attachments a ON a.key=j.value) AS invoice_files
      FROM expenses e JOIN categories k ON k.id=e.category LEFT JOIN covers c ON c.id=e.cover_id
      WHERE e.custodian=? AND e.seq<? ORDER BY e.seq DESC LIMIT 201`, target, before))).map(expenseView);
    case 'charges': return rows(stmt(db, 'SELECT seq,id,amount,date,method,reference,description,created FROM charges WHERE custodian=? AND seq<? ORDER BY seq DESC LIMIT 201', target, before));
    case 'covers': return rows(stmt(db, `SELECT seq,id,status,total,created,reviewed,reason,voucher_no,
      json_array_length(snapshot,'$.items') AS item_count FROM covers WHERE custodian=? AND seq<? ORDER BY seq DESC LIMIT 201`, target, before));
    default: missing();
  }
}

async function configure(db, user, input) {
  requireFinance(user);
  const company = clean(input.company, 'نام مجموعه', 100, false);
  const limit = integer(input.ceiling, 'سقف ثبت', 0);
  const pettyCode = code(input.petty_code, 'کد معین تنخواه');
  const next = integer(input.next_no, 'شماره بعدی سند', 1, 2147483647);
  await stmt(db, 'UPDATE settings SET company=?,ceiling=?,petty_code=?,next_no=? WHERE id=1', company, limit, pettyCode, next).run();
}

async function category(db, user, input) {
  requireFinance(user);
  const name = clean(input.name, 'نام دسته هزینه', 80);
  const account = code(input.code, 'کد معین هزینه');
  const detail = code(input.detail, 'کد تفصیلی هزینه');
  const active = input.active === false ? 0 : 1;
  const id = input.id ? clean(input.id, 'شناسه دسته', 45) : crypto.randomUUID();
  await stmt(db, `INSERT INTO categories(id,name,code,detail,active) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,code=excluded.code,detail=excluded.detail,active=excluded.active`,
  id, name, account, detail, active).run();
}

async function member(db, user, input) {
  if (user.role !== 'owner') deny();
  const name = clean(input.name, 'نام همکار', 80);
  const address = email(input.email);
  const role = input.role === 'accountant' ? 'accountant' : 'custodian';
  const found = await stmt(db, 'SELECT * FROM members WHERE email=?', address).first();
  const requested = await stmt(db, 'SELECT role FROM app_credentials WHERE email=?', address).first();
  if (requested && requested.role !== role) throw new ClientError('نقش همکار با درخواست ثبت‌نام او یکسان نیست.', 409);
  if (found?.role === 'owner') throw new ClientError('حساب مالک از این بخش قابل تغییر نیست.');
  if (found && found.role !== role) throw new ClientError('این ایمیل قبلاً با نقش دیگری ثبت شده است.', 409);
  await stmt(db, `INSERT INTO members(email,name,role) VALUES(?,?,?)
    ON CONFLICT(email) DO UPDATE SET name=excluded.name WHERE members.role=excluded.role`, address, name, role).run();
}

async function approveMember(db, user, input) {
  if (user.role !== 'owner') deny();
  const address = email(input.email);
  const existing = await stmt(db, 'SELECT email FROM app_credentials WHERE email=?', address).first();
  if (!existing) missing();
  await stmt(db, `INSERT OR IGNORE INTO members(email,name,actor_id,role)
    SELECT email,name,actor_id,role FROM app_credentials WHERE email=?`, address).run();
}

async function setDetail(db, user, input) {
  requireFinance(user);
  const target = await fund(db, user, input.fund);
  const account = code(input.code, 'کد تفصیلی تنخواه‌دار');
  await stmt(db, `INSERT INTO fund_details(custodian,code) VALUES(?,?)
    ON CONFLICT(custodian) DO UPDATE SET code=excluded.code`, target, account).run();
}

async function charge(db, user, input) {
  requireFinance(user);
  const target = await fund(db, user, input.fund);
  const id = uuid(input.id);
  const amount = integer(input.amount, 'مبلغ شارژ');
  const day = date(input.date);
  const method = clean(input.method, 'روش پرداخت');
  if (!methods.has(method)) throw new ClientError('روش پرداخت را انتخاب کنید.');
  const reference = clean(input.reference, 'شماره پیگیری یا مرجع', 100);
  const description = clean(input.description, 'توضیحات', 250, false);
  await stmt(db, `INSERT INTO charges(id,custodian,amount,date,method,reference,description,actor,created)
    VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
  id, target, amount, day, method, reference, description, user.email, now()).run();
}

const LIMIT = 4 * 1024 * 1024;
const allowedSignatures = [
  ['application/pdf', bytes => bytes.slice(0, 5).join() === '37,80,68,70,45'],
  ['image/jpeg', bytes => bytes.slice(0, 3).join() === '255,216,255'],
  ['image/png', bytes => bytes.slice(0, 8).join() === '137,80,78,71,13,10,26,10'],
  ['image/webp', bytes => bytes.slice(0, 4).join() === '82,73,70,70' && bytes.slice(8, 12).join() === '87,69,66,80'],
];

async function describeFile(file, label) {
  if (!(file instanceof File) || !file.size) throw new ClientError(label + ' را بارگذاری کنید.');
  if (file.size > LIMIT) throw new ClientError('حجم هر ضمیمه حداکثر ۴ مگابایت است.');
  const start = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const type = allowedSignatures.find(([, matches]) => matches(start))?.[0];
  if (!type) throw new ClientError('ضمیمه باید PDF یا تصویر JPG، PNG یا WebP باشد.');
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
  if (!payment || !invoices.length) throw new ClientError('ثبت هزینه به مدرک پرداخت و فاکتور جداگانه نیاز دارد.');
  const evidence = [payment, ...invoices];
  if (new Set(evidence.map(file => file.sha)).size !== evidence.length) {
    throw new ClientError('مدرک پرداخت و فاکتورها باید فایل‌های جداگانه باشند.');
  }
  return { payment, invoices, added: evidence.filter(file => file.file) };
}

async function expense(request, db, bucket, user) {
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
  if (old && (old.cover_id || old.state === 'void')) throw new ClientError('این هزینه در حال حاضر قابل ویرایش نیست.', 409);
  if (!old && await stmt(db, 'SELECT id FROM expenses WHERE id=? AND custodian=?', opId, target).first()) return;
  const rev = old ? integer(form.get('rev'), 'نسخه هزینه', 1, 1e8) : null;
  if (old && rev !== old.rev) throw new ClientError('این هزینه تغییر کرده است. صفحه را تازه کنید.', 409);
  const amount = integer(form.get('amount'), 'مبلغ هزینه');
  const day = date(form.get('date'));
  const category = clean(form.get('category'), 'دسته هزینه');
  const method = clean(form.get('method'), 'روش پرداخت');
  if (!methods.has(method)) throw new ClientError('روش پرداخت را انتخاب کنید.');
  const description = clean(form.get('description'), 'شرح هزینه', 220);
  const reference = clean(digits(form.get('reference')), 'شماره پیگیری پرداخت', 100, method === 'transfer');
  const actor = form.get('mode') === 'custodian' ? false : finance(user);
  const current = await stmt(db, 'SELECT ceiling FROM settings WHERE id=1').first();
  if (!actor && (current.ceiling === 0 || amount >= current.ceiling)) {
    throw new ClientError(current.ceiling ? 'مبلغ باید کمتر از سقف ثبت تنخواه‌دار باشد.' : 'ابتدا حسابدار باید سقف ثبت هزینه را تعیین کند.');
  }
  const available = await stmt(db, 'SELECT id FROM categories WHERE id=? AND (active=1 OR id=?)', category, old?.category ?? '').first();
  if (!available) throw new ClientError('دسته هزینه غیرفعال است.');
  const evidence = await expensedEvidence(db, old, form);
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
    const write = old
      ? stmt(db, `UPDATE expenses SET amount=?,date=?,category=?,description=?,method=?,reference=?,payment=?,invoices=?,
          updated=?,actor=?,state='ready',rev=rev+1 WHERE id=? AND custodian=? AND rev=? AND cover_id IS NULL AND state<>'void'
          AND (?=1 OR ?<(SELECT ceiling FROM settings WHERE id=1))
          AND EXISTS(SELECT 1 FROM categories WHERE id=? AND (active=1 OR id=?))`,
        amount, day, category, description, method, reference, ...fileArgs, updated, user.email, old.id, target, rev, Number(actor), amount, category, old.category)
      : stmt(db, `INSERT INTO expenses(id,custodian,amount,date,category,description,method,reference,payment,invoices,actor,created,updated)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE (?=1 OR ?<(SELECT ceiling FROM settings WHERE id=1))
          AND EXISTS(SELECT 1 FROM categories WHERE id=? AND active=1) ON CONFLICT(id) DO NOTHING`,
        opId, target, amount, day, category, description, method, reference, ...fileArgs, user.email, updated, updated, Number(actor), amount, category);
    const queries = [...evidenceStmts, write];
    // A no-op from a concurrent change also removes newly staged metadata in this transaction.
    if (staged.length) {
      queries.push(stmt(db, `DELETE FROM attachments WHERE key IN (SELECT value FROM json_each(?))
        AND NOT EXISTS(SELECT 1 FROM expenses e WHERE e.id=? AND e.payment=?
          AND e.invoices=? AND e.updated=?)`, JSON.stringify(staged), old?.id ?? opId, ...fileArgs, updated));
    }
    const result = await db.batch(queries);
    if (result[evidenceStmts.length].meta.changes !== 1) {
      if (!old && await stmt(db, 'SELECT id FROM expenses WHERE id=? AND custodian=?', opId, target).first()) {
        await bucket.delete(staged).catch(() => {});
        return;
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
}

async function voidExpense(db, user, input) {
  const target = await fund(db, user, input.fund);
  const outcome = await stmt(db, `UPDATE expenses SET state='void',rev=rev+1,updated=?
    WHERE id=? AND custodian=? AND cover_id IS NULL AND state<>'void' AND rev=?`,
  now(), uuid(input.id), target, integer(input.rev, 'نسخه هزینه', 1, 1e8)).run();
  if (outcome.meta.changes !== 1) throw new ClientError('این هزینه دیگر قابل لغو نیست.', 409);
}

async function submitCover(db, user, input) {
  const target = await fund(db, user, input.fund);
  const id = uuid(input.id);
  const selected = Array.isArray(input.expenses) ? [...new Set(input.expenses.map(uuid))] : [];
  if (!selected.length || selected.length > 25) throw new ClientError('برای هر روکش ۱ تا ۲۵ هزینه آماده را انتخاب کنید.');
  const selection = JSON.stringify(selected);
  const result = await db.batch([
    stmt(db, `INSERT INTO covers(id,custodian,actor,created,snapshot,total)
      SELECT ?,?,?,?,json_object(
        'company',(SELECT company FROM settings WHERE id=1),
        'custodian',(SELECT name FROM members WHERE email=?),
        'items',json_group_array(json_object('seq',e.seq,'date',e.date,'category',e.category,
          'category_name',k.name,'amount',e.amount,'description',e.description,'method',e.method,'reference',e.reference,
          'proof',json_object('key',p.key,'name',p.name,'type',p.type,'bytes',p.bytes),
          'invoices',json((SELECT json_group_array(json_object('key',a.key,'name',a.name,'type',a.type,'bytes',a.bytes))
            FROM json_each(e.invoices) j JOIN attachments a ON a.key=j.value))))
      ),SUM(e.amount)
      FROM expenses e JOIN categories k ON k.id=e.category JOIN attachments p ON p.key=e.payment
      WHERE e.custodian=? AND e.state='ready' AND e.cover_id IS NULL AND e.id IN (SELECT value FROM json_each(?))
      AND NOT EXISTS(SELECT 1 FROM covers WHERE id=?)
      HAVING COUNT(*)=?`, id, target, user.email, now(), target, target, selection, id, selected.length),
    stmt(db, `UPDATE expenses SET cover_id=?,rev=rev+1 WHERE custodian=? AND state='ready' AND cover_id IS NULL
      AND id IN (SELECT value FROM json_each(?))
      AND EXISTS(SELECT 1 FROM covers WHERE id=? AND custodian=? AND status='submitted')
      AND NOT EXISTS(SELECT 1 FROM expenses WHERE cover_id=?)`, id, target, selection, id, target, id),
  ]);
  if (result[0].meta.changes === 1 && result[1].meta.changes === selected.length) return id;
  if (!result[0].meta.changes && await stmt(db, 'SELECT id FROM covers WHERE id=? AND custodian=?', id, target).first()) return id;
  throw new ClientError('وضعیت بعضی ردیف‌ها تغییر کرده است. فهرست هزینه‌ها را تازه کنید.', 409);
}

async function getCover(db, user, id) {
  const cover = await stmt(db, `SELECT c.*,m.name AS reviewer_name
    FROM covers c LEFT JOIN members m ON m.email=c.reviewer WHERE c.id=?`, uuid(id)).first();
  if (!cover || (!finance(user) && cover.custodian !== user.email)) missing();
  cover.snapshot = parse(cover.snapshot);
  cover.snapshot.items.sort((a, b) => a.seq - b.seq);
  return cover;
}

async function review(db, user, input) {
  requireFinance(user);
  const cover = await getCover(db, user, input.id);
  if (cover.status !== 'submitted') {
    if (cover.status === input.action && cover.reviewer === user.email) return;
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
  const voucherNo = integer(input.number, 'شماره سند سپیدار', 1, 2147483647);
  const voucherDate = date(input.date);
  const items = cover.snapshot.items;
  if (items.some(item => item.date > voucherDate)) throw new ClientError('تاریخ سند باید برابر یا بعد از آخرین هزینه باشد.');
  const [configResult, custodianResult, mappingsResult] = await db.batch([
    stmt(db, 'SELECT petty_code FROM settings WHERE id=1'),
    stmt(db, 'SELECT code FROM fund_details WHERE custodian=?', cover.custodian),
    stmt(db, 'SELECT id,code,detail FROM categories WHERE id IN (SELECT value FROM json_each(?))',
      JSON.stringify([...new Set(items.map(item => item.category))])),
  ]);
  const pettyCode = configResult.results[0]?.petty_code;
  const pettyDetail = custodianResult.results[0]?.code;
  if (!pettyCode) throw new ClientError('کد معین تنخواه را در تنظیمات وارد کنید.');
  if (!pettyDetail) throw new ClientError('کد تفصیلی صاحب این تنخواه را در تنظیمات وارد کنید.');
  const mappings = new Map(mappingsResult.results.map(entry => [entry.id, entry]));
  const lines = items.map(item => {
    const entry = mappings.get(item.category);
    if (!entry?.code) throw new ClientError('کد معین برای «' + item.category_name + '» در تنظیمات تعریف نشده است.');
    return { code: entry.code, detail: entry.detail, debit: item.amount * 10, credit: 0,
      description: item.description, reference: item.reference };
  });
  lines.push({ code: pettyCode, detail: pettyDetail, debit: 0, credit: cover.total * 10,
    description: 'هزینه‌های روکش تنخواه ' + cover.seq, reference: '' });
  const result = await db.batch([
    stmt(db, `UPDATE covers SET status='approved',reviewer=?,reviewed=?,voucher_no=?,voucher_date=?,voucher=?
      WHERE id=? AND status='submitted'`, user.email, reviewed, voucherNo, voucherDate, JSON.stringify(lines), cover.id),
    stmt(db, `UPDATE settings SET next_no=MAX(next_no,?) WHERE id=1
      AND EXISTS(SELECT 1 FROM covers WHERE id=? AND status='approved' AND voucher_no=?)`, voucherNo + 1, cover.id, voucherNo),
  ]);
  if (result[0].meta.changes !== 1) throw new ClientError('این روکش هم‌زمان بررسی شده است. صفحه را تازه کنید.', 409);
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
  const user = await signedInMember(request, db);
  if (request.method === 'GET') {
    if (path === '/api/state') return json(await state(db, user, url.searchParams.get('fund')));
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
      return voucherFile(cover);
    }
    delete cover.voucher;
    return json(cover);
  }
  if (request.method !== 'POST') return json({ error: 'روش درخواست مجاز نیست.' }, 405);

  if (path === '/api/expense') {
    await expense(request, db, env.BUCKET, user);
    return json({ ok: true });
  }
  if (Number(request.headers.get('content-length')) > 65536) throw new ClientError('حجم درخواست بیش از حد مجاز است.', 413);
  const input = await request.json();
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ClientError('محتوای درخواست معتبر نیست.');
  switch (path) {
    case '/api/settings': await configure(db, user, input); break;
    case '/api/category': await category(db, user, input); break;
    case '/api/member': await member(db, user, input); break;
    case '/api/member/approve': await approveMember(db, user, input); break;
    case '/api/detail': await setDetail(db, user, input); break;
    case '/api/charge': await charge(db, user, input); break;
    case '/api/void': await voidExpense(db, user, input); break;
    case '/api/review': await review(db, user, input); break;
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
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
  } });
}

function fail(error) {
  if (error instanceof ClientError) return json({ error: error.message }, error.status);
  const message = String(error.cause ?? '') + ' ' + String(error.message ?? '');
  if (message.includes('fund_balance')) return json({ error: 'مبلغ هزینه از مانده قابل مصرف بیشتر است.' }, 409);
  if (message.includes('charges.custodian') || message.includes('expenses.custodian') || message.includes('expense_unique_ref')) {
    return json({ error: 'این شماره پیگیری برای همین تنخواه و روش پرداخت قبلاً ثبت شده است.' }, 409);
  }
  if (message.includes('covers.voucher_no')) return json({ error: 'این شماره سند قبلاً استفاده شده است.' }, 409);
  if (message.includes('categories.name')) return json({ error: 'دسته‌ای با همین نام وجود دارد.' }, 409);
  if (error instanceof SyntaxError) return json({ error: 'محتوای درخواست معتبر نیست.' }, 400);
  console.error(error.name, error.message);
  return json({ error: 'ذخیره یا دریافت اطلاعات موفق نبود. دوباره تلاش کنید.' }, 500);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(request, env, url); } catch (error) { return fail(error); }
    }
    const asset = assets[url.pathname];
    if (!asset || request.method !== 'GET') return new Response('پیدا نشد', { status: 404 });
    if (url.pathname === '/') return html(asset.body);
    return new Response(asset.binary ? Uint8Array.from(atob(asset.body), char => char.charCodeAt(0)) : asset.body, { headers: {
      'Content-Type': asset.type, 'Cache-Control': asset.binary ? 'public, max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff',
    } });
  },
};
