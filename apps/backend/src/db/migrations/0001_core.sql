-- Schema di base: utenti, clienti, tessere, campi, prezzi, impostazioni, storico, outbox.
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Ruolo applicativo a privilegi minimi. La password viene impostata dal comando di migrazione.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'palle_app') THEN
    CREATE ROLE palle_app NOLOGIN;
  END IF;
END
$$;

CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  role                 text NOT NULL CHECK (role IN ('customer', 'reception', 'admin')),
  login                citext NOT NULL UNIQUE,
  password_hash        text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT false,
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  locale               text NOT NULL DEFAULT 'it' CHECK (locale IN ('it', 'en', 'de', 'fr')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
-- Un solo amministratore (spec §2.10).
CREATE UNIQUE INDEX users_single_admin ON users ((true)) WHERE role = 'admin';

CREATE TABLE customers (
  user_id               uuid PRIMARY KEY REFERENCES users (id),
  first_name            text NOT NULL,
  last_name             text NOT NULL,
  birth_date            date,
  email                 citext UNIQUE,
  phone_enc             text,
  status                text NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'deletion_pending', 'anonymized')),
  deletion_requested_at timestamptz,
  anonymized_at         timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_personal_data_present CHECK (
    status = 'anonymized'
    OR (birth_date IS NOT NULL AND email IS NOT NULL AND phone_enc IS NOT NULL)
  )
);

CREATE TABLE cards (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id  uuid NOT NULL REFERENCES customers (user_id),
  number       text NOT NULL UNIQUE CHECK (number ~ '^[0-9A-HJKMNP-TV-Z]{10}$'),
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'active', 'blocked', 'replaced', 'deactivated')),
  block_reason text CHECK (block_reason IN ('lost', 'other')),
  block_note   text,
  activated_at timestamptz,
  activated_by uuid REFERENCES users (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cards_block_reason_iff_blocked CHECK ((status = 'blocked') = (block_reason IS NOT NULL))
);
-- Una persona, una tessera valida.
CREATE UNIQUE INDEX cards_one_valid_per_customer ON cards (customer_id)
  WHERE status IN ('pending', 'active', 'blocked');

CREATE TABLE courts (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  sport        text NOT NULL CHECK (sport IN ('calcio', 'tennis', 'canestro', 'bocce')),
  name         text NOT NULL UNIQUE,
  slot_minutes integer NOT NULL,
  active       boolean NOT NULL DEFAULT true,
  sort_order   integer NOT NULL DEFAULT 0,
  -- Durate fisse: 90 minuti per il calcio, 60 per gli altri (spec §2.1).
  CONSTRAINT courts_fixed_duration CHECK (
    (sport = 'calcio' AND slot_minutes = 90) OR (sport <> 'calcio' AND slot_minutes = 60)
  )
);

CREATE TABLE court_prices (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  court_id    uuid NOT NULL REFERENCES courts (id),
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 0 AND 1000000),
  valid_from  timestamptz NOT NULL,
  created_by  uuid REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX court_prices_lookup ON court_prices (court_id, valid_from DESC, id DESC);

CREATE TABLE settings (
  id                          boolean PRIMARY KEY DEFAULT true CHECK (id),
  open_time                   time NOT NULL DEFAULT '08:00',
  close_time                  time NOT NULL DEFAULT '23:00',
  cancellation_window_minutes integer NOT NULL DEFAULT 120 CHECK (cancellation_window_minutes BETWEEN 1 AND 2880),
  booking_horizon_days        integer NOT NULL DEFAULT 14 CHECK (booking_horizon_days BETWEEN 1 AND 60),
  max_active_bookings         integer NOT NULL DEFAULT 3 CHECK (max_active_bookings BETWEEN 1 AND 20),
  strike_block_threshold      integer NOT NULL DEFAULT 2 CHECK (strike_block_threshold BETWEEN 1 AND 10),
  facility_info               jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by                  uuid REFERENCES users (id),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT settings_hours_order CHECK (open_time < close_time)
);
INSERT INTO settings DEFAULT VALUES;

CREATE TABLE audit_log (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  at          timestamptz NOT NULL,
  actor_type  text NOT NULL CHECK (actor_type IN ('user', 'system', 'cli')),
  actor_id    uuid REFERENCES users (id),
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   uuid,
  reason      text,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_log_entity ON audit_log (entity_type, entity_id);
CREATE INDEX audit_log_at ON audit_log (at DESC);

CREATE TABLE notification_outbox (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  channel       text NOT NULL CHECK (channel IN ('customer', 'staff')),
  user_id       uuid REFERENCES users (id),
  template      text NOT NULL,
  params        jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key    text UNIQUE,
  scheduled_for timestamptz NOT NULL,
  attempts      integer NOT NULL DEFAULT 0,
  last_error    text,
  sent_at       timestamptz,
  failed_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbox_customer_has_user CHECK (channel = 'staff' OR user_id IS NOT NULL)
);
CREATE INDEX notification_outbox_pending ON notification_outbox (scheduled_for)
  WHERE sent_at IS NULL AND failed_at IS NULL;

-- Privilegi minimi per l'applicazione: nessun DELETE, storico append-only.
GRANT USAGE ON SCHEMA public TO palle_app;
GRANT SELECT, INSERT ON users TO palle_app;
GRANT UPDATE (login, password_hash, must_change_password, status, locale, updated_at) ON users TO palle_app;
GRANT SELECT, INSERT ON customers TO palle_app;
GRANT UPDATE (first_name, last_name, birth_date, email, phone_enc, status, deletion_requested_at, anonymized_at)
  ON customers TO palle_app;
GRANT SELECT, INSERT ON cards TO palle_app;
GRANT UPDATE (status, block_reason, block_note, activated_at, activated_by) ON cards TO palle_app;
GRANT SELECT ON courts TO palle_app;
GRANT UPDATE (name, active, sort_order) ON courts TO palle_app;
GRANT SELECT, INSERT ON court_prices TO palle_app;
GRANT SELECT ON settings TO palle_app;
GRANT UPDATE (open_time, close_time, cancellation_window_minutes, booking_horizon_days, max_active_bookings,
              strike_block_threshold, facility_info, updated_by, updated_at) ON settings TO palle_app;
GRANT SELECT, INSERT ON audit_log TO palle_app;
GRANT SELECT, INSERT ON notification_outbox TO palle_app;
GRANT UPDATE (scheduled_for, attempts, last_error, sent_at, failed_at) ON notification_outbox TO palle_app;
