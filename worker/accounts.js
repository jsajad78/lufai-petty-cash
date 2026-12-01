import { ClientError, clean, code, missing, rows, stmt } from './common.js';
import { ledgerCustodianDetails } from './ledger.js';

const levels = new Set(['general', 'subsidiary', 'detail']);

function levelOf(value) {
  if (!levels.has(value)) throw new ClientError('سطح کدینگ معتبر نیست.');
  return value;
}

function normalized(entry) {
  const level = levelOf(entry?.level);
  return {
    level,
    code: code(entry.code, 'کد حساب', true),
    name: clean(entry.name, 'عنوان حساب', 220),
    parent: level === 'subsidiary' ? code(entry.parent, 'کد کل') : '',
  };
}

function normalizeList(entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 5000) {
    throw new ClientError('فایل باید ۱ تا ۵٬۰۰۰ کد یکتا داشته باشد.');
  }
  const staged = new Map();
  for (const value of entries) {
    const entry = normalized(value);
    const key = entry.level + ':' + entry.code;
    const old = staged.get(key);
    if (old && (old.name !== entry.name || old.parent !== entry.parent)) {
      throw new ClientError('عنوان یا حساب کلِ کد ' + entry.code + ' در فایل یکسان نیست.');
    }
    staged.set(key, entry);
  }
  return [...staged.values()];
}

const insertList = `INSERT INTO account_catalog(level,code,name,parent)
  SELECT json_extract(value,'$.level'),json_extract(value,'$.code'),
    json_extract(value,'$.name'),json_extract(value,'$.parent') FROM json_each(?)`;

// حسابدار فایل سپیدار را برای معین و تفصیلی وارد می‌کند؛ حساب کل در اختیار مدیر است.
export async function saveCatalog(db, entries, limits = {}) {
  const list = normalizeList(entries);
  const accepted = limits.levels ? list.filter(entry => limits.levels.includes(entry.level)) : list;
  const skipped = list.length - accepted.length;
  if (!accepted.length) throw new ClientError('در این فایل کد معین یا تفصیلی نیست؛ حساب کل را مدیر تعریف می‌کند.', 409);
  await stmt(db, insertList + ` WHERE 1 ON CONFLICT(level,code) DO UPDATE SET
    name=excluded.name,parent=CASE WHEN excluded.parent<>'' THEN excluded.parent ELSE account_catalog.parent END
    WHERE account_catalog.archived=0`, JSON.stringify(accepted)).run();
  return { count: accepted.length, skipped };
}

export async function ensureDefaultCatalog(env) {
  if (!env.ZARYAAL_ACCOUNT_SEED_01) return;
  const db = env.DB;
  const chartId = 'zaryaal-initial-chart';
  const mappingId = 'zaryaal-petty-mappings-v1';
  const existing = await stmt(db, 'SELECT id FROM catalog_seed WHERE id=?', mappingId).first();
  if (existing) {
    await ensurePettyCategories(env);
    return;
  }
  const writes = [];
  if (!await stmt(db, 'SELECT id FROM catalog_seed WHERE id=?', chartId).first()) {
    const encoded = Object.keys(env).filter(key => /^ZARYAAL_ACCOUNT_SEED_\d{2}$/.test(key))
      .sort().map(key => env[key]).join('');
    const archive = Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0));
    const plain = new Response(new Blob([archive]).stream().pipeThrough(new DecompressionStream('gzip')));
    const list = normalizeList(await plain.json());
    writes.push(
      stmt(db, insertList + ' WHERE NOT EXISTS(SELECT 1 FROM catalog_seed WHERE id=?) ON CONFLICT(level,code) DO NOTHING',
        JSON.stringify(list), chartId),
      stmt(db, `UPDATE settings SET
        company=CASE WHEN TRIM(company)='' THEN 'شرکت سرمایه زریال' ELSE company END,
        petty_code=CASE WHEN TRIM(petty_code)='' AND EXISTS(
          SELECT 1 FROM account_catalog WHERE level='subsidiary' AND code='121503' AND archived=0) THEN '121503' ELSE petty_code END
        WHERE id=1 AND NOT EXISTS(SELECT 1 FROM catalog_seed WHERE id=?)`, chartId),
      stmt(db, 'INSERT INTO catalog_seed(id) VALUES(?) ON CONFLICT(id) DO NOTHING', chartId),
    );
  }
  const defaults = [
    { id: 'transport', name: 'حمل‌ونقل و پیک', code: '611206' },
    { id: 'office', name: 'ملزومات اداری', code: '611204' },
    { id: 'service', name: 'تعمیر و نگهداری', code: '611202' },
  ];
  writes.push(
    stmt(db, `UPDATE categories AS k SET code=json_extract(j.value,'$.code') FROM json_each(?) j
      WHERE k.id=json_extract(j.value,'$.id') AND k.name=json_extract(j.value,'$.name') AND k.code='' AND k.detail='' AND k.active=1
      AND EXISTS(SELECT 1 FROM account_catalog a WHERE a.level='subsidiary' AND a.code=json_extract(j.value,'$.code') AND a.archived=0)
      AND NOT EXISTS(SELECT 1 FROM catalog_seed WHERE id=?)`, JSON.stringify(defaults), mappingId),
    stmt(db, 'INSERT INTO catalog_seed(id) VALUES(?) ON CONFLICT(id) DO NOTHING', mappingId),
  );
  await db.batch(writes);
  await ensurePettyCategories(env);
}

async function ensurePettyCategories(env) {
  if (!env.ZARYAAL_LEDGER_PETTY_DETAILS) return;
  const db = env.DB;
  const marker = 'zaryaal-petty-expense-categories-v1';
  if (await stmt(db, 'SELECT id FROM catalog_seed WHERE id=?', marker).first()) return;
  // The 6112 series contains operating expenses. The two 6212 accounts
  // below also appear on vouchers with petty cash in the 1405 ledger.
  await db.batch([
    stmt(db, `INSERT OR IGNORE INTO categories(id,name,code,detail,active)
      SELECT 'sepidar-'||a.code,a.name,a.code,'',1 FROM account_catalog a
      WHERE a.level='subsidiary' AND a.archived=0 AND (a.code GLOB '6112[0-9][0-9]' OR a.code IN ('621201','621203'))
        AND NOT EXISTS(SELECT 1 FROM categories c WHERE c.code=a.code)
        AND NOT EXISTS(SELECT 1 FROM catalog_seed WHERE id=?)
      ORDER BY a.code`, marker),
    stmt(db, 'INSERT OR IGNORE INTO catalog_seed(id) VALUES(?)', marker),
  ]);
}

export function ledgerCustodians() {
  return ledgerCustodianDetails.map(({ code: detailCode, name }) => ({ code: detailCode, name }));
}

export function catalog(db, includeArchived) {
  return rows(stmt(db, 'SELECT level,code,name,parent,archived FROM account_catalog WHERE (?=1 OR archived=0) ORDER BY level,code',
    Number(includeArchived)));
}

export async function assertSepidarCodes(db, entries) {
  const codes = entries.filter(entry => entry.code);
  if (!codes.length) return;
  const unknown = await stmt(db, `SELECT json_extract(j.value,'$.label') AS label, json_extract(j.value,'$.code') AS code
    FROM json_each(?) j
    WHERE NOT EXISTS (SELECT 1 FROM account_catalog a WHERE a.level=json_extract(j.value,'$.level')
      AND a.code=json_extract(j.value,'$.code') AND a.archived=0)
    LIMIT 1`, JSON.stringify(codes)).first();
  if (unknown) throw new ClientError(unknown.label + ' با کد «' + unknown.code + '» در فهرست فعال سپیدار نیست.', 409);
}

const unreferenced = `NOT (
  (a.level='general' AND EXISTS(SELECT 1 FROM account_catalog WHERE level='subsidiary' AND parent=a.code AND archived=0))
  OR (a.level='subsidiary' AND (
    EXISTS(SELECT 1 FROM settings WHERE petty_code=a.code)
    OR EXISTS(SELECT 1 FROM categories WHERE code=a.code)
  ))
  OR (a.level='detail' AND (
    EXISTS(SELECT 1 FROM categories WHERE detail=a.code)
    OR EXISTS(SELECT 1 FROM fund_details WHERE code=a.code)
  ))
)`;

export async function manageCatalog(db, input) {
  const level = levelOf(input.level);
  const operation = input.operation;
  if (operation === 'remove' || operation === 'restore') {
    const key = code(input.code, 'کد حساب', true);
    const removing = operation === 'remove';
    const row = await stmt(db, 'SELECT name,parent,archived FROM account_catalog WHERE level=? AND code=?', level, key).first();
    if (!row) missing();
    if (Boolean(row.archived) === removing) return;
    const condition = removing ? unreferenced :
      "(a.parent='' OR EXISTS(SELECT 1 FROM account_catalog WHERE level='general' AND code=a.parent AND archived=0))";
    const result = await stmt(db, `UPDATE account_catalog AS a SET archived=? WHERE a.level=? AND a.code=? AND ` + condition,
      Number(removing), level, key).run();
    if (!result.meta.changes) throw new ClientError(removing ?
      'این حساب در تنظیمات یا در یک حساب معین استفاده شده است. ابتدا آن ارتباط را تغییر دهید.' :
      'برای بازیابی این حساب، ابتدا حساب کلِ آن را فعال کنید.', 409);
    return;
  }
  const entry = normalized(input);
  const parentAvailable = "(?='' OR EXISTS(SELECT 1 FROM account_catalog WHERE level='general' AND code=? AND archived=0))";
  if (operation === 'add') {
    // کدی که قبلاً حذف شده با همین کد و عنوان دوباره فعال می‌شود.
    const added = await stmt(db, `INSERT INTO account_catalog(level,code,name,parent)
      SELECT ?,?,?,? WHERE ` + parentAvailable + ` ON CONFLICT(level,code) DO UPDATE SET
      name=excluded.name,parent=excluded.parent,archived=0
      WHERE account_catalog.archived=1`,
    level, entry.code, entry.name, entry.parent, entry.parent, entry.parent).run();
    if (!added.meta.changes) {
      const active = await stmt(db, `SELECT 1 AS found FROM account_catalog WHERE level=? AND code=? AND archived=0`,
        level, entry.code).first();
      throw new ClientError(active ? 'این کد قبلاً تعریف شده است. برای تغییر عنوان، همان کد را ویرایش کنید.' :
        'حساب کل انتخاب‌شده در دسترس نیست.', 409);
    }
    return;
  }
  if (operation !== 'edit') throw new ClientError('عملیات کدینگ معتبر نیست.');
  const original = code(input.original, 'کد قبلی', true);
  const edited = await stmt(db, `UPDATE account_catalog AS a SET code=?,name=?,parent=? WHERE a.level=? AND a.code=? AND a.archived=0
    AND (?=a.code OR (` + unreferenced + ` AND NOT EXISTS(
      SELECT 1 FROM account_catalog WHERE level=a.level AND code=?
    ))) AND (a.parent=? OR ` + parentAvailable + ')',
  entry.code, entry.name, entry.parent, level, original, entry.code, entry.code, entry.parent, entry.parent, entry.parent).run();
  if (!edited.meta.changes) throw new ClientError('حساب انتخاب‌شده در دسترس نیست، کد جدید تکراری است یا کد فعلی در تنظیمات استفاده می‌شود.', 409);
}
