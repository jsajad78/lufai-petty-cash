import { stmt } from './common.js';

// Manual delivery takes one selected group. Automatic delivery archives all ready
// rows in groups of 25, using the same snapshot and numbering rules.
export function coverWrites(db, { id, target, actor, created, selected = null, expenseId = null, operation = null }) {
  const selection = selected ? JSON.stringify(selected) : null;
  return [
    stmt(db, `WITH request AS (
        SELECT ? AS id, ? AS fund, ? AS actor, ? AS created, ? AS picked, ? AS expense, ? AS operation
      ), rules AS MATERIALIZED (
        SELECT r.*,
          (SELECT company FROM settings WHERE id=1) AS company,
          (SELECT auto_cover_balance FROM settings WHERE id=1) AS threshold,
          (SELECT name FROM members WHERE email=r.fund) AS custodian,
          COALESCE((SELECT MAX(COALESCE(number,seq)) FROM covers WHERE custodian=r.fund),0) AS last_number,
          COALESCE((SELECT SUM(amount) FROM charges WHERE custodian=r.fund),0)
            - COALESCE((SELECT SUM(amount) FROM expenses WHERE custodian=r.fund AND state<>'void'),0)
            - COALESCE((SELECT SUM(amount) FROM personal_withdrawals WHERE custodian=r.fund AND returned_at IS NULL),0) AS balance
        FROM request r
      ), ready AS (
        SELECT e.*, (ROW_NUMBER() OVER (ORDER BY e.seq)-1)/25 AS part
        FROM expenses e CROSS JOIN rules r
        WHERE e.custodian=r.fund AND e.state='ready' AND e.cover_id IS NULL AND (
          (r.picked IS NOT NULL AND e.id IN (SELECT value FROM json_each(r.picked))) OR
          (r.picked IS NULL AND changes()=1 AND r.threshold>0 AND r.balance<r.threshold
            AND EXISTS(SELECT 1 FROM expenses WHERE id=r.expense AND custodian=r.fund AND last_operation=r.operation))
        )
      ), grouped AS (
        SELECT e.part, SUM(e.amount) AS total, COUNT(*) AS count,
          json_group_array(json_object('seq',e.seq,'date',e.date,'category',e.category,
            'category_name',k.name,'amount',e.amount,'description',e.description,'method',e.method,'reference',e.reference,
            'invoice_waiver_limit',e.invoice_waiver_limit,'created',e.created,'center_code',e.center_code,'center_name',e.center_name,
            'proof',json_object('key',p.key,'name',p.name,'type',p.type,'bytes',p.bytes),
            'invoices',json((SELECT json_group_array(json_object('key',a.key,'name',a.name,'type',a.type,'bytes',a.bytes))
              FROM json_each(e.invoices) j JOIN attachments a ON a.key=j.value)))) AS items
        FROM ready e JOIN categories k ON k.id=e.category JOIN attachments p ON p.key=e.payment
        GROUP BY e.part
      )
      INSERT INTO covers(id,custodian,actor,created,number,snapshot,total,batch_id,balance_at_close)
      SELECT CASE WHEN g.part=0 THEN r.id ELSE substr(r.id,1,24)||printf('%012x',g.part) END,
        r.fund,r.actor,r.created,r.last_number+1+g.part,
        json_object('company',r.company,'custodian',r.custodian,'items',json(g.items)),g.total,r.operation,
        CASE WHEN r.picked IS NULL THEN r.balance ELSE NULL END
      FROM grouped g CROSS JOIN rules r
      WHERE (r.picked IS NULL OR g.count=json_array_length(r.picked))
        AND NOT EXISTS(SELECT 1 FROM covers WHERE id=r.id OR (custodian=r.fund AND batch_id=r.operation))
      ORDER BY g.part`, id, target, actor, created, selection, expenseId, operation),
    stmt(db, `WITH matched AS (
        SELECT c.id AS cover, json_extract(j.value,'$.seq') AS seq
        FROM covers c, json_each(c.snapshot,'$.items') j
        WHERE c.custodian=? AND c.status='submitted'
          AND ((? IS NULL AND c.id=?) OR (? IS NOT NULL AND c.batch_id=?))
      )
      UPDATE expenses AS e SET cover_id=matched.cover,rev=rev+1 FROM matched
      WHERE e.seq=matched.seq AND e.custodian=? AND e.state='ready' AND e.cover_id IS NULL`, target, operation, id, operation, operation, target),
  ];
}
