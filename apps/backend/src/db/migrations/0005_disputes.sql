-- Contestazioni e richieste di aiuto dei clienti (spec §5.2, §6.9, D19).
CREATE TABLE disputes (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id     uuid NOT NULL REFERENCES customers (user_id),
  type            text NOT NULL CHECK (type IN ('dispute', 'support')),
  booking_id      uuid REFERENCES bookings (id),
  payment_id      uuid REFERENCES payments (id),
  strike_id       uuid REFERENCES strikes (id),
  message         text CHECK (message IS NULL OR char_length(message) BETWEEN 1 AND 2000), -- NULL solo dopo l'anonimizzazione
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected', 'closed')),
  resolution_note text CHECK (resolution_note IS NULL OR char_length(resolution_note) BETWEEN 1 AND 1000),
  resolved_by     uuid REFERENCES users (id),
  resolved_at     timestamptz,
  created_at      timestamptz NOT NULL,
  CONSTRAINT disputes_one_link CHECK (num_nonnulls(booking_id, payment_id, strike_id) <= 1),
  CONSTRAINT disputes_resolution_consistent CHECK ((status = 'open') = (resolved_at IS NULL) AND (status = 'open') = (resolved_by IS NULL)),
  CONSTRAINT disputes_outcome_by_type CHECK (
    status = 'open' OR (type = 'dispute' AND status IN ('accepted', 'rejected')) OR (type = 'support' AND status = 'closed'))
);
CREATE INDEX disputes_open ON disputes (created_at) WHERE status = 'open';
CREATE INDEX disputes_customer ON disputes (customer_id, created_at);
GRANT SELECT, INSERT ON disputes TO palle_app;
GRANT UPDATE (status, resolution_note, resolved_by, resolved_at, message) ON disputes TO palle_app;
