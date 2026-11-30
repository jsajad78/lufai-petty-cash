import { ClientError, clean, digits, missing, now, rows, stmt, uuid } from './common.js';

export async function exceptions(db, target) {
  const [flagged, withdrawals] = await db.batch([
    stmt(db, `SELECT e.seq,e.amount,e.date,e.description,m.name,c.id AS cover_id,COALESCE(c.number,c.seq) AS number,
      json_extract(c.decisions,'$."'||e.seq||'"') AS reason
      FROM expenses e JOIN covers c ON c.id=e.cover_id JOIN members m ON m.email=e.custodian
      WHERE (? IS NULL OR e.custodian=?) AND c.flagged_total>0 AND json_extract(c.decisions,'$."'||e.seq||'"') IS NOT NULL
      ORDER BY c.seq DESC,e.seq DESC`, target, target),
    stmt(db, `SELECT p.id,p.custodian,m.name,p.amount,p.date,p.reference,p.description,p.created,p.returned_at,p.returned_reference,
      a.key AS payment,a.name AS filename
      FROM personal_withdrawals p JOIN attachments a ON a.key=p.payment JOIN members m ON m.email=p.custodian
      WHERE (? IS NULL OR p.custodian=?) ORDER BY p.returned_at IS NOT NULL,p.created DESC`, target, target),
  ]);
  return { flagged: flagged.results, withdrawals: withdrawals.results };
}

export async function saveWithdrawal(db, bucket, target, input, payment) {
  const { id, amount, day, reference, description } = input;
  const duplicate = await stmt(db, 'SELECT custodian FROM personal_withdrawals WHERE id=?', id).first();
  if (duplicate?.custodian === target) return;
  if (duplicate) missing();
  await bucket.put(payment.key, payment.file, { httpMetadata: { contentType: payment.type } });
  try {
    const result = await db.batch([
      stmt(db, `INSERT INTO attachments(key,custodian,name,type,bytes,sha)
        SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM personal_withdrawals WHERE id=?)`,
      payment.key, target, payment.name, payment.type, payment.bytes, payment.sha, id),
      stmt(db, `INSERT INTO personal_withdrawals(id,custodian,amount,date,reference,description,payment,created)
        SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM attachments WHERE key=?)`,
      id, target, amount, day, reference, description, payment.key, now(), payment.key),
    ]);
    if (!result[1].meta.changes) {
      await bucket.delete(payment.key).catch(() => {});
      const previous = await stmt(db, 'SELECT custodian FROM personal_withdrawals WHERE id=?', id).first();
      if (previous?.custodian !== target) missing();
    }
  } catch (error) {
    // Retain the file if the database committed before a lost response.
    const found = await rows(stmt(db, 'SELECT key FROM attachments WHERE key=?', payment.key)).catch(() => null);
    if (found && !found.length) await bucket.delete(payment.key).catch(() => {});
    throw error;
  }
}

export async function confirmReturn(db, target, user, input) {
  const id = uuid(input.id);
  const ref = clean(digits(input.reference), 'شماره پیگیری وجه برگشتی', 100);
  const result = await stmt(db, `UPDATE personal_withdrawals SET returned_at=?,returned_by=?,returned_reference=?
    WHERE id=? AND custodian=? AND returned_at IS NULL`, now(), user.email, ref, id, target).run();
  if (result.meta.changes) return;
  const saved = await stmt(db, 'SELECT returned_reference FROM personal_withdrawals WHERE id=? AND custodian=?', id, target).first();
  if (!saved) missing();
  if (saved.returned_reference !== ref) throw new ClientError('بازگشت وجه این برداشت قبلاً ثبت شده است.', 409);
}
