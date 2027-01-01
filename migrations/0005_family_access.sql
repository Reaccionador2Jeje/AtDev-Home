-- A private, unguessable access link plus a personal PIN. The user id is
-- family:<id>; activating an invitation grants only the member role.
CREATE TABLE IF NOT EXISTS family_access (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  pin_hash TEXT,
  salt TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_until INTEGER NOT NULL DEFAULT 0,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK ((pin_hash IS NULL AND salt IS NULL) OR (pin_hash IS NOT NULL AND salt IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS family_access_home ON family_access(home_id, revoked_at, expires_at);
