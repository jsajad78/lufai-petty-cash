ALTER TABLE settings ADD COLUMN receivable_code TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE account_catalog (
  level TEXT NOT NULL CHECK(level IN ('general','subsidiary','detail')),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  parent TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(level,code)
);
--> statement-breakpoint
CREATE TABLE cost_centers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
--> statement-breakpoint
CREATE TABLE fund_centers (
  custodian TEXT NOT NULL REFERENCES members(email),
  center TEXT NOT NULL REFERENCES cost_centers(id),
  PRIMARY KEY(custodian,center)
);
--> statement-breakpoint
ALTER TABLE expenses ADD COLUMN center TEXT REFERENCES cost_centers(id);
--> statement-breakpoint
ALTER TABLE expenses ADD COLUMN center_code TEXT;
--> statement-breakpoint
ALTER TABLE expenses ADD COLUMN center_name TEXT;
--> statement-breakpoint
CREATE TABLE expense_revisions (
  expense TEXT NOT NULL REFERENCES expenses(id),
  rev INTEGER NOT NULL,
  actor TEXT NOT NULL REFERENCES members(email),
  saved_at TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  PRIMARY KEY(expense,rev)
);
--> statement-breakpoint
CREATE TRIGGER expense_keep_evidence BEFORE UPDATE OF last_operation ON expenses
WHEN OLD.last_operation IS NOT NEW.last_operation
BEGIN
  INSERT INTO expense_revisions VALUES(OLD.id,OLD.rev,OLD.actor,OLD.updated,
    json_object('amount',OLD.amount,'date',OLD.date,'category',OLD.category,'description',OLD.description,
      'method',OLD.method,'reference',OLD.reference,'payment',OLD.payment,'invoices',json(OLD.invoices),
      'center_code',OLD.center_code,'center_name',OLD.center_name));
END;
--> statement-breakpoint
ALTER TABLE covers ADD COLUMN debt_total INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE covers ADD COLUMN decisions TEXT NOT NULL DEFAULT '{}';
