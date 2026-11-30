ALTER TABLE account_catalog ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1));
--> statement-breakpoint
CREATE TABLE catalog_seed (
  id TEXT PRIMARY KEY
);
