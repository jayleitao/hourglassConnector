-- People who signed in to this site with Google.
CREATE TABLE users (
  id TEXT PRIMARY KEY,            -- "g-" + Google subject id
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);

-- Each person's Hourglass session (cookies), AES-GCM encrypted with TOKEN_KEY; user id bound as AAD.
CREATE TABLE hourglass_sessions (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  iv TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  hourglass_name TEXT,            -- who it's signed in as, for the setup page
  congregation TEXT,
  status TEXT NOT NULL,           -- 'ok' | 'expired'
  checked_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
