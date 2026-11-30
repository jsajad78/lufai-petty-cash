ALTER TABLE covers ADD COLUMN flagged_total INTEGER NOT NULL DEFAULT 0 CHECK(flagged_total>=0);
--> statement-breakpoint
CREATE TABLE personal_withdrawals (
  id TEXT PRIMARY KEY,
  custodian TEXT NOT NULL REFERENCES members(email),
  amount INTEGER NOT NULL CHECK(amount>0),
  date TEXT NOT NULL,
  reference TEXT NOT NULL,
  description TEXT NOT NULL,
  payment TEXT NOT NULL REFERENCES attachments(key),
  created TEXT NOT NULL,
  returned_at TEXT,
  returned_by TEXT REFERENCES members(email),
  returned_reference TEXT,
  UNIQUE(custodian,reference)
);
--> statement-breakpoint
CREATE INDEX personal_withdrawals_by_fund ON personal_withdrawals(custodian,created DESC);
--> statement-breakpoint
DROP TRIGGER expense_balance_insert;
--> statement-breakpoint
DROP TRIGGER expense_balance_update;
--> statement-breakpoint
CREATE TRIGGER expense_balance_insert BEFORE INSERT ON expenses
WHEN NEW.amount > COALESCE((SELECT SUM(amount) FROM charges WHERE custodian=NEW.custodian),0)
 - COALESCE((SELECT SUM(amount) FROM expenses WHERE custodian=NEW.custodian AND state<>'void'),0)
 - COALESCE((SELECT SUM(amount) FROM personal_withdrawals WHERE custodian=NEW.custodian AND returned_at IS NULL),0)
BEGIN
  SELECT RAISE(ABORT, 'fund_balance');
END;
--> statement-breakpoint
CREATE TRIGGER expense_balance_update BEFORE UPDATE OF amount ON expenses
WHEN NEW.amount > COALESCE((SELECT SUM(amount) FROM charges WHERE custodian=NEW.custodian),0)
 - COALESCE((SELECT SUM(amount) FROM expenses WHERE custodian=NEW.custodian AND id<>NEW.id AND state<>'void'),0)
 - COALESCE((SELECT SUM(amount) FROM personal_withdrawals WHERE custodian=NEW.custodian AND returned_at IS NULL),0)
BEGIN
  SELECT RAISE(ABORT, 'fund_balance');
END;
--> statement-breakpoint
CREATE TRIGGER personal_withdrawal_duplicate BEFORE INSERT ON personal_withdrawals
WHEN EXISTS(SELECT 1 FROM expenses WHERE custodian=NEW.custodian AND reference=NEW.reference AND state<>'void')
BEGIN
  SELECT RAISE(ABORT, 'withdrawal_reference_in_use');
END;
--> statement-breakpoint
CREATE TRIGGER expense_withdrawal_duplicate BEFORE INSERT ON expenses
WHEN NEW.reference<>'' AND EXISTS(SELECT 1 FROM personal_withdrawals WHERE custodian=NEW.custodian AND reference=NEW.reference)
BEGIN
  SELECT RAISE(ABORT, 'withdrawal_reference_in_use');
END;
--> statement-breakpoint
CREATE TRIGGER expense_withdrawal_duplicate_update BEFORE UPDATE OF reference ON expenses
WHEN NEW.reference<>'' AND EXISTS(SELECT 1 FROM personal_withdrawals WHERE custodian=NEW.custodian AND reference=NEW.reference)
BEGIN
  SELECT RAISE(ABORT, 'withdrawal_reference_in_use');
END;
