import { ClientError, clean, code, rows, stmt, uuid } from './common.js';

export async function saveCatalog(db, entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 5000) {
    throw new ClientError('فایل باید ۱ تا ۵٬۰۰۰ کد یکتا داشته باشد.');
  }
  const staged = new Map();
  for (const entry of entries) {
    if (!entry || !['general', 'subsidiary', 'detail'].includes(entry.level)) throw new ClientError('سطح کدینگ معتبر نیست.');
    const entryCode = code(entry.code, 'کد حساب', true);
    const name = clean(entry.name, 'عنوان حساب', 220);
    const parent = entry.level === 'subsidiary' ? code(entry.parent, 'کد کل') : '';
    const key = entry.level + ':' + entryCode;
    const old = staged.get(key);
    if (old && (old.name !== name || old.parent !== parent)) throw new ClientError('عنوان یا حساب کلِ کد ' + entryCode + ' در فایل یکسان نیست.');
    staged.set(key, { level: entry.level, code: entryCode, name, parent });
  }
  await stmt(db, `INSERT INTO account_catalog(level,code,name,parent)
    SELECT json_extract(value,'$.level'),json_extract(value,'$.code'),
      json_extract(value,'$.name'),json_extract(value,'$.parent') FROM json_each(?) WHERE 1
    ON CONFLICT(level,code) DO UPDATE SET name=excluded.name,parent=excluded.parent`,
  JSON.stringify([...staged.values()])).run();
  return { count: staged.size };
}

export async function catalog(db) {
  return rows(stmt(db, 'SELECT level,code,name,parent FROM account_catalog ORDER BY level,code'));
}

export async function costCenters(db, input) {
  if (input.active === false) {
    const selected = input.centers ?? [input.id];
    if (!Array.isArray(selected) || !selected.length || selected.length > 75) throw new ClientError('۱ تا ۷۵ مرکز هزینه انتخاب کنید.');
    const ids = [...new Set(selected.map(uuid))];
    await stmt(db, 'UPDATE cost_centers SET active=0 WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(ids)).run();
    return;
  }
  const entries = input.entries;
  if (!Array.isArray(entries) || !entries.length || entries.length > 75) throw new ClientError('۱ تا ۷۵ مرکز هزینه وارد کنید.');
  const seen = new Set();
  const normalized = entries.map(entry => {
    const centerCode = code(entry?.code, 'کد مرکز هزینه', true);
    if (seen.has(centerCode)) throw new ClientError('کد مرکز هزینه تکراری است.');
    seen.add(centerCode);
    return { id: crypto.randomUUID(), code: centerCode, name: clean(entry?.name, 'نام مرکز هزینه', 120) };
  });
  await stmt(db, `INSERT INTO cost_centers(id,code,name)
    SELECT json_extract(value,'$.id'),json_extract(value,'$.code'),json_extract(value,'$.name')
    FROM json_each(?) WHERE 1 ON CONFLICT(code) DO UPDATE SET name=excluded.name,active=1`, JSON.stringify(normalized)).run();
}

export async function assignCenters(db, target, selected) {
  if (!Array.isArray(selected) || selected.length > 75) throw new ClientError('فهرست مراکز هزینه نامعتبر است.');
  const ids = [...new Set(selected.map(uuid))];
  const encoded = JSON.stringify(ids);
  const result = await db.batch([
    stmt(db, `DELETE FROM fund_centers WHERE custodian=? AND center NOT IN (SELECT value FROM json_each(?))
      AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM cost_centers WHERE id=j.value AND active=1))`,
    target, encoded, encoded),
    stmt(db, `INSERT OR IGNORE INTO fund_centers(custodian,center) SELECT ?,j.value FROM json_each(?) j
      WHERE NOT EXISTS(SELECT 1 FROM json_each(?) x WHERE NOT EXISTS(SELECT 1 FROM cost_centers WHERE id=x.value AND active=1))`,
    target, encoded, encoded),
    stmt(db, 'SELECT COUNT(*) AS found FROM cost_centers WHERE active=1 AND id IN (SELECT value FROM json_each(?))', encoded),
  ]);
  if (result[2].results[0].found !== ids.length) throw new ClientError('یکی از مراکز غیرفعال است. فهرست را تازه کنید.', 409);
}

export function reviewDecisions(input, items) {
  const selected = input.debts ?? {};
  if (!selected || typeof selected !== 'object' || Array.isArray(selected)) throw new ClientError('ردیف‌های مغایر معتبر نیستند.');
  const applicable = new Set(items.map(item => String(item.seq)));
  return Object.fromEntries(Object.entries(selected).map(([seq, reason]) => {
    if (!applicable.has(seq)) throw new ClientError('ردیف مغایر متعلق به این روکش نیست.');
    return [seq, clean(reason, 'دلیل مغایرت', 250)];
  }));
}
