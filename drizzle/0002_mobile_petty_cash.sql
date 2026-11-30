ALTER TABLE settings ADD COLUMN receipt_only_limit INTEGER NOT NULL DEFAULT 0 CHECK (receipt_only_limit>=0);
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN auto_cover_balance INTEGER NOT NULL DEFAULT 0 CHECK (auto_cover_balance>=0);
--> statement-breakpoint
ALTER TABLE covers ADD COLUMN number INTEGER CHECK (number>0);
--> statement-breakpoint
ALTER TABLE covers ADD COLUMN batch_id TEXT;
--> statement-breakpoint
ALTER TABLE covers ADD COLUMN balance_at_close INTEGER CHECK (balance_at_close>=0);
--> statement-breakpoint
CREATE UNIQUE INDEX covers_fund_number ON covers(custodian,number) WHERE number IS NOT NULL;
--> statement-breakpoint
CREATE INDEX covers_by_batch ON covers(custodian,batch_id) WHERE batch_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE expenses RENAME TO expenses_previous;
--> statement-breakpoint
CREATE TABLE expenses (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  custodian TEXT NOT NULL REFERENCES members(email),
  amount INTEGER NOT NULL CHECK (amount>0),
  date TEXT NOT NULL,
  category TEXT NOT NULL REFERENCES categories(id),
  description TEXT NOT NULL,
  method TEXT NOT NULL,
  reference TEXT NOT NULL,
  payment TEXT NOT NULL,
  invoices TEXT NOT NULL CHECK (
    json_type(invoices)='array' AND json_array_length(invoices) BETWEEN 0 AND 3
    AND (json_array_length(invoices)>0 OR COALESCE(invoice_waiver_limit,0)>=amount)
  ),
  actor TEXT NOT NULL REFERENCES members(email),
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','correct','void')),
  rev INTEGER NOT NULL DEFAULT 1,
  cover_id TEXT REFERENCES covers(id),
  invoice_waiver_limit INTEGER CHECK (invoice_waiver_limit>=0),
  last_operation TEXT
);
--> statement-breakpoint
INSERT INTO expenses (seq,id,custodian,amount,date,category,description,method,reference,payment,invoices,actor,created,updated,state,rev,cover_id)
SELECT seq,id,custodian,amount,date,category,description,method,reference,payment,invoices,actor,created,updated,state,rev,cover_id
FROM expenses_previous;
--> statement-breakpoint
DROP TABLE expenses_previous;
--> statement-breakpoint
CREATE INDEX expenses_by_fund ON expenses(custodian,seq DESC);
--> statement-breakpoint
CREATE INDEX expenses_by_cover ON expenses(cover_id);
--> statement-breakpoint
CREATE UNIQUE INDEX expense_unique_ref ON expenses(custodian, method, reference)
WHERE state<>'void' AND reference<>'';
--> statement-breakpoint
CREATE TRIGGER expense_balance_insert BEFORE INSERT ON expenses
WHEN NEW.amount > COALESCE((SELECT SUM(amount) FROM charges WHERE custodian=NEW.custodian),0)
 - COALESCE((SELECT SUM(amount) FROM expenses WHERE custodian=NEW.custodian AND state<>'void'),0)
BEGIN
  SELECT RAISE(ABORT, 'fund_balance');
END;
--> statement-breakpoint
CREATE TRIGGER expense_balance_update BEFORE UPDATE OF amount ON expenses
WHEN NEW.amount > COALESCE((SELECT SUM(amount) FROM charges WHERE custodian=NEW.custodian),0)
 - COALESCE((SELECT SUM(amount) FROM expenses WHERE custodian=NEW.custodian AND id<>NEW.id AND state<>'void'),0)
BEGIN
  SELECT RAISE(ABORT, 'fund_balance');
END;
