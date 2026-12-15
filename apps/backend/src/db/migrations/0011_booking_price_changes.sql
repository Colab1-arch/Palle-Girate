-- Cambio di prezzo dell'admin sulle prenotazioni con etichetta non pagate (spec allineamento §7.5, E7).

-- Ogni cambio di prezzo lascia una traccia: prezzo di prima, prezzo nuovo, nota obbligatoria, chi e quando.
CREATE TABLE booking_price_changes (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  booking_id      uuid NOT NULL REFERENCES bookings (id),
  old_price_cents integer NOT NULL CHECK (old_price_cents BETWEEN 0 AND 10000000),
  new_price_cents integer NOT NULL CHECK (new_price_cents BETWEEN 0 AND 10000000),
  note            text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
  changed_by      uuid NOT NULL REFERENCES users (id),
  changed_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_price_changes_booking ON booking_price_changes (booking_id, changed_at);

GRANT SELECT, INSERT ON booking_price_changes TO palle_app;
GRANT UPDATE (price_cents) ON bookings TO palle_app;
