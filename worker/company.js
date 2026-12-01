import { ClientError, clean, code, rows, stmt, uuid } from './common.js';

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

export async function ensureCostCenter(db, centerCode, name) {
  const existing = await stmt(db, 'SELECT id FROM cost_centers WHERE code=?', centerCode).first();
  if (existing) {
    if (name) await stmt(db, 'UPDATE cost_centers SET name=?,active=1 WHERE id=?', name, existing.id).run();
    return existing.id;
  }
  const id = crypto.randomUUID();
  await stmt(db, 'INSERT INTO cost_centers(id,code,name) VALUES(?,?,?)', id, centerCode,
    name || 'مرکز هزینه ' + centerCode).run();
  return id;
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
  const selected = input.flags ?? input.debts ?? {};
  if (!selected || typeof selected !== 'object' || Array.isArray(selected)) throw new ClientError('ردیف‌های مغایر معتبر نیستند.');
  const applicable = new Set(items.map(item => String(item.seq)));
  return Object.fromEntries(Object.entries(selected).map(([seq, reason]) => {
    if (!applicable.has(seq)) throw new ClientError('ردیف مغایر متعلق به این روکش نیست.');
    return [seq, clean(reason, 'دلیل مغایرت', 250)];
  }));
}

export function reviewCenters(db, target) {
  return rows(stmt(db, `SELECT c.id,c.code,c.name FROM cost_centers c WHERE c.active=1 AND (
    EXISTS(SELECT 1 FROM fund_centers f WHERE f.custodian=? AND f.center=c.id)
    OR NOT EXISTS(SELECT 1 FROM fund_centers f JOIN cost_centers fc ON fc.id=f.center AND fc.active=1 WHERE f.custodian=?)
  ) ORDER BY c.name,c.code`, target, target));
}

export function allocateCenters(centers, items, requested = {}) {
  if (!requested || typeof requested !== 'object' || Array.isArray(requested) ||
    Object.keys(requested).some(seq => !items.some(item => String(item.seq) === seq))) {
    throw new ClientError('فهرست مراکز هزینه با ردیف‌های پذیرفته‌شده سازگار نیست.');
  }
  const options = new Map(centers.map(center => [center.id, center]));
  const changes = new Map();
  for (const item of items) {
    const chosen = requested[item.seq];
    if (!chosen && item.center_code) continue;
    const center = chosen ? options.get(uuid(chosen)) : centers.length === 1 ? centers[0] : null;
    if (!center && (chosen || centers.length)) {
      throw new ClientError('مرکز هزینهٔ «' + item.description + '» را از فهرست انتخاب کنید.');
    }
    if (center) changes.set(item.seq, center);
  }
  return changes;
}
