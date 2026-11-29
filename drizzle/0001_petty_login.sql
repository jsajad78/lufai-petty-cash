CREATE TABLE app_credentials (
  email TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('accountant','custodian')),
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE app_sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES app_credentials(email),
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX app_sessions_expiry ON app_sessions(expires);
--> statement-breakpoint
CREATE TABLE app_signin_attempts (
  actor_id TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
