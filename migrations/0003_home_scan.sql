CREATE TABLE home_scan (
  home_id TEXT PRIMARY KEY REFERENCES homes(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
