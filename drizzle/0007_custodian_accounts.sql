ALTER TABLE app_credentials ADD COLUMN username TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX app_credentials_username ON app_credentials(username) WHERE username IS NOT NULL;
