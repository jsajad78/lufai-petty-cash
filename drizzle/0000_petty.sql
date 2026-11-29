CREATE TABLE members (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  actor_id TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('owner','accountant','custodian'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX members_one_owner ON members(role) WHERE role='owner';
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id=1),
  company TEXT NOT NULL DEFAULT '',
  ceiling INTEGER NOT NULL DEFAULT 0 CHECK (ceiling>=0),
  petty_code TEXT NOT NULL DEFAULT '',
  next_no INTEGER NOT NULL DEFAULT 1 CHECK (next_no>0)
);
--> statement-breakpoint
INSERT INTO settings(id) VALUES (1);
--> statement-breakpoint
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
);
--> statement-breakpoint
INSERT INTO categories (id,name) VALUES
('transport','حمل‌ونقل و پیک'),('office','ملزومات اداری'),('service','تعمیر و نگهداری'),('other','سایر هزینه‌ها');
--> statement-breakpoint
CREATE TABLE fund_details (
  custodian TEXT PRIMARY KEY REFERENCES members(email),
  code TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE charges (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  custodian TEXT NOT NULL REFERENCES members(email),
  amount INTEGER NOT NULL CHECK (amount>0),
  date TEXT NOT NULL,
  method TEXT NOT NULL,
  reference TEXT NOT NULL,
  description TEXT NOT NULL,
  actor TEXT NOT NULL REFERENCES members(email),
  created TEXT NOT NULL,
  UNIQUE(custodian,method,reference)
);
--> statement-breakpoint
CREATE INDEX charges_by_fund ON charges(custodian);
--> statement-breakpoint
CREATE TABLE covers (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  custodian TEXT NOT NULL REFERENCES members(email),
  actor TEXT NOT NULL REFERENCES members(email),
  created TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','returned')),
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
  total INTEGER NOT NULL CHECK(total>0),
  reviewed TEXT,
  reviewer TEXT REFERENCES members(email),
  reason TEXT,
  voucher_no INTEGER UNIQUE,
  voucher_date TEXT,
  voucher TEXT CHECK (voucher IS NULL OR json_valid(voucher))
);
--> statement-breakpoint
CREATE INDEX covers_by_fund ON covers(custodian,seq DESC);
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
  invoices TEXT NOT NULL CHECK (json_array_length(invoices) BETWEEN 1 AND 3),
  actor TEXT NOT NULL REFERENCES members(email),
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','correct','void')),
  rev INTEGER NOT NULL DEFAULT 1,
  cover_id TEXT REFERENCES covers(id)
);
--> statement-breakpoint
CREATE INDEX expenses_by_fund ON expenses(custodian,seq DESC);
--> statement-breakpoint
CREATE INDEX expenses_by_cover ON expenses(cover_id);
--> statement-breakpoint
CREATE UNIQUE INDEX expense_unique_ref ON expenses(custodian, method, reference)
WHERE state<>'void' AND reference<>'';
--> statement-breakpoint
CREATE TABLE attachments (
  key TEXT PRIMARY KEY,
  custodian TEXT NOT NULL REFERENCES members(email),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  sha TEXT NOT NULL
);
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
