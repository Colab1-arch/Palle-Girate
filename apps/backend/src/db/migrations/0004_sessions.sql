-- Sessioni lato server (spec §7.1): nel DB solo l'hash SHA-256 del token, revocabili subito.
CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  token_hash   text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id      uuid NOT NULL REFERENCES users (id),
  created_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  user_agent   text CHECK (char_length(user_agent) <= 200)
);
CREATE INDEX sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL;

GRANT SELECT, INSERT ON sessions TO palle_app;
GRANT UPDATE (last_seen_at, expires_at, revoked_at) ON sessions TO palle_app;
