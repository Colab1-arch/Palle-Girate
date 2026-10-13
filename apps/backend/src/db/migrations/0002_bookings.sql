-- Prenotazioni, serie ricorrenti, chiusure, pagamenti e strike.

CREATE TABLE booking_series (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  court_id         uuid NOT NULL REFERENCES courts (id),
  customer_id      uuid REFERENCES customers (user_id),
  label            text CHECK (char_length(label) BETWEEN 1 AND 120),
  weekday          smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  slot_start_local time NOT NULL,
  slot_count       smallint NOT NULL CHECK (slot_count BETWEEN 1 AND 20),
  date_from        date NOT NULL,
  date_to          date NOT NULL,
  created_by       uuid NOT NULL REFERENCES users (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_series_dates CHECK (date_to >= date_from),
  CONSTRAINT booking_series_owner CHECK (customer_id IS NOT NULL OR label IS NOT NULL)
);

CREATE TABLE bookings (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  court_id         uuid NOT NULL REFERENCES courts (id),
  customer_id      uuid REFERENCES customers (user_id),
  label            text CHECK (char_length(label) BETWEEN 1 AND 120),
  kind             text NOT NULL CHECK (kind IN ('standard', 'special')),
  series_id        uuid REFERENCES booking_series (id),
  rescheduled_from uuid REFERENCES bookings (id),
  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz NOT NULL,
  price_cents      integer NOT NULL CHECK (price_cents BETWEEN 0 AND 10000000),
  price_note       text,
  state            text NOT NULL DEFAULT 'active'
                   CHECK (state IN ('active', 'cancelled', 'late_cancelled', 'closure_cancelled')),
  payment_state    text NOT NULL DEFAULT 'due'
                   CHECK (payment_state IN ('due', 'paid', 'unpaid_strike', 'waived', 'none')),
  created_by       uuid REFERENCES users (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  cancelled_at     timestamptz,
  cancelled_by     uuid REFERENCES users (id),
  cancel_reason    text,
  reminder_sent_at timestamptz,
  CONSTRAINT bookings_valid_period CHECK (ends_at > starts_at),
  CONSTRAINT bookings_owner CHECK (
    (kind = 'standard' AND customer_id IS NOT NULL)
    OR (kind = 'special' AND (customer_id IS NOT NULL OR label IS NOT NULL))
  ),
  -- Combinazioni ammesse di stato e pagamento (spec §5.2).
  CONSTRAINT bookings_state_payment CHECK (
    (state = 'active' AND payment_state IN ('due', 'paid', 'unpaid_strike', 'waived'))
    OR (state = 'cancelled' AND payment_state = 'none')
    OR (state = 'late_cancelled' AND payment_state IN ('due', 'paid', 'unpaid_strike', 'waived'))
    OR (state = 'closure_cancelled' AND payment_state IN ('none', 'paid'))
  ),
  -- PRIORITÀ 1: nessuna doppia prenotazione dello stesso campo, garantita dal database.
  CONSTRAINT bookings_court_no_overlap EXCLUDE USING gist (
    court_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (state = 'active'),
  -- Nessuna fascia sovrapposta per lo stesso cliente (solo prenotazioni standard).
  CONSTRAINT bookings_customer_no_overlap EXCLUDE USING gist (
    customer_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (state = 'active' AND kind = 'standard')
);
CREATE INDEX bookings_customer_active ON bookings (customer_id, starts_at) WHERE state = 'active';
CREATE INDEX bookings_due_by_end ON bookings (ends_at) WHERE payment_state = 'due';
CREATE INDEX bookings_court_start ON bookings (court_id, starts_at);

CREATE TABLE court_closures (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  court_id   uuid NOT NULL REFERENCES courts (id),
  starts_at  timestamptz NOT NULL,
  ends_at    timestamptz NOT NULL,
  reason     text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT court_closures_period CHECK (ends_at > starts_at)
);
CREATE INDEX court_closures_lookup ON court_closures USING gist (court_id, tstzrange(starts_at, ends_at, '[)'));

CREATE TABLE payments (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  booking_id   uuid NOT NULL REFERENCES bookings (id),
  kind         text NOT NULL CHECK (kind IN ('payment', 'refund')),
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 0 AND 10000000),
  received_by  uuid NOT NULL REFERENCES users (id),
  received_at  timestamptz NOT NULL,
  note         text,
  voided_at    timestamptz,
  voided_by    uuid REFERENCES users (id),
  void_reason  text,
  CONSTRAINT payments_void_complete CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL)
  )
);
CREATE INDEX payments_booking ON payments (booking_id);
CREATE INDEX payments_received_at ON payments (received_at);

CREATE TABLE strikes (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id  uuid NOT NULL REFERENCES customers (user_id),
  booking_id   uuid REFERENCES bookings (id),
  kind         text NOT NULL CHECK (kind IN ('automatic', 'manual')),
  reason       text,
  created_by   uuid REFERENCES users (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  cleared_at   timestamptz,
  cleared_by   uuid REFERENCES users (id),
  clear_reason text CHECK (clear_reason IN ('payment', 'admin_waiver')),
  clear_note   text,
  CONSTRAINT strikes_kind_shape CHECK (
    (kind = 'automatic' AND booking_id IS NOT NULL) OR (kind = 'manual' AND reason IS NOT NULL)
  ),
  CONSTRAINT strikes_clear_complete CHECK ((cleared_at IS NULL) = (clear_reason IS NULL))
);
-- Rete di sicurezza: mai due strike automatici ATTIVI per la stessa prenotazione.
-- (Uno strike azzerato non impedisce un nuovo strike se un pagamento viene poi annullato.)
CREATE UNIQUE INDEX strikes_one_active_automatic_per_booking ON strikes (booking_id)
  WHERE kind = 'automatic' AND cleared_at IS NULL;
CREATE INDEX strikes_active_by_customer ON strikes (customer_id) WHERE cleared_at IS NULL;

GRANT SELECT, INSERT ON booking_series TO palle_app;
GRANT SELECT, INSERT ON bookings TO palle_app;
GRANT UPDATE (state, payment_state, cancelled_at, cancelled_by, cancel_reason, reminder_sent_at) ON bookings TO palle_app;
GRANT SELECT, INSERT ON court_closures TO palle_app;
GRANT SELECT, INSERT ON payments TO palle_app;
GRANT UPDATE (voided_at, voided_by, void_reason) ON payments TO palle_app;
GRANT SELECT, INSERT ON strikes TO palle_app;
GRANT UPDATE (cleared_at, cleared_by, clear_reason, clear_note) ON strikes TO palle_app;
