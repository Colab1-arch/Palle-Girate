-- Interventi straordinari dell'admin (spec allineamento §7.3, M7).

-- Motivo della cancellazione straordinaria, mostrato al cliente nella sua area.
ALTER TABLE bookings
  ADD COLUMN cancel_note text CHECK (cancel_note IS NULL OR char_length(cancel_note) BETWEEN 1 AND 500);

-- Spostamenti straordinari: la prenotazione si aggiorna sul posto (pagamento, strike e storico restano attaccati
-- alla stessa riga) e qui resta la traccia di ogni spostamento, con la posizione di prima e il motivo.
CREATE TABLE booking_moves (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  booking_id     uuid NOT NULL REFERENCES bookings (id),
  from_court_id  uuid NOT NULL REFERENCES courts (id),
  from_starts_at timestamptz NOT NULL,
  from_ends_at   timestamptz NOT NULL,
  to_court_id    uuid NOT NULL REFERENCES courts (id),
  to_starts_at   timestamptz NOT NULL,
  to_ends_at     timestamptz NOT NULL,
  reason         text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  moved_by       uuid NOT NULL REFERENCES users (id),
  moved_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_moves_from_period CHECK (from_ends_at > from_starts_at),
  CONSTRAINT booking_moves_to_period CHECK (to_ends_at > to_starts_at)
);
CREATE INDEX booking_moves_booking ON booking_moves (booking_id, moved_at);

GRANT SELECT, INSERT ON booking_moves TO palle_app;
GRANT UPDATE (cancel_note, court_id, starts_at, ends_at) ON bookings TO palle_app;
