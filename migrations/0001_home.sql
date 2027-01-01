PRAGMA foreign_keys = ON;
CREATE TABLE users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE oauth_attempts (
  state_hash TEXT PRIMARY KEY, browser_hash TEXT NOT NULL, verifier TEXT NOT NULL,
  nonce TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX oauth_expiry ON oauth_attempts(expires_at);
CREATE TABLE homes (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE memberships (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('owner','member')),
  joined_at INTEGER NOT NULL, PRIMARY KEY(home_id,user_id)
);
CREATE INDEX membership_user ON memberships(user_id);
CREATE TABLE invites (
  hash TEXT PRIMARY KEY, home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL, used_at INTEGER
);
CREATE TABLE items (
  id TEXT PRIMARY KEY, home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('tasks','shopping','events','expenses','recipes','meals','notes','pantry','devices')),
  data TEXT NOT NULL CHECK(json_valid(data)), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id)
);
CREATE INDEX items_home_kind ON items(home_id,kind,updated_at);
CREATE TABLE ai_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(user_id,day)
);
CREATE TABLE ai_global (
  day TEXT PRIMARY KEY, count INTEGER NOT NULL
);
