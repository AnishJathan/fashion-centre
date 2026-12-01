ALTER TABLE users ADD COLUMN apple_refresh_token TEXT;

CREATE INDEX sessions_subject ON sessions(kind, subject);
CREATE INDEX grants_subject ON grants(subject, provider);
CREATE INDEX predictions_owner ON predictions(user_id);

CREATE TABLE account_deletions (
  account_id TEXT PRIMARY KEY,
  apple_sub_hash TEXT,
  apple_refresh_token TEXT,
  requested_at INTEGER NOT NULL,
  retry_at INTEGER NOT NULL,
  photo_removed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX account_deletions_due ON account_deletions(retry_at);

CREATE TABLE photo_writes (
  account_id TEXT PRIMARY KEY,
  lease TEXT NOT NULL,
  expires INTEGER NOT NULL
);

CREATE TABLE try_on_attempts (
  id TEXT PRIMARY KEY,
  account_id TEXT,
  fingerprint TEXT,
  started_at INTEGER NOT NULL,
  counts_toward_limit INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX try_on_attempts_by_account ON try_on_attempts(account_id, started_at);
CREATE INDEX try_on_attempts_by_time ON try_on_attempts(started_at);
INSERT INTO try_on_attempts (id, account_id, started_at, counts_toward_limit)
SELECT id, user_id, unixepoch(), 0 FROM predictions;
