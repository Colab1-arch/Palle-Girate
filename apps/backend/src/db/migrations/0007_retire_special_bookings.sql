-- Ritiro delle prenotazioni speciali e delle serie ricorrenti (piano 6).
-- Ogni prenotazione ha ora un cliente, e il vincolo per cliente vale per tutte le prenotazioni attive.
-- La migrazione non cancella né converte dati: se ne trova di speciali si ferma, e la transazione
-- lascia lo schema com'era.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM bookings WHERE kind <> 'standard') OR EXISTS (SELECT 1 FROM booking_series) THEN
    RAISE EXCEPTION '0007: esistono prenotazioni speciali o serie ricorrenti. Vedi README, «Database di sviluppo e migrazione 0007».';
  END IF;
END
$$;

ALTER TABLE bookings DROP CONSTRAINT bookings_customer_no_overlap, DROP CONSTRAINT bookings_owner;

ALTER TABLE bookings DROP COLUMN series_id, DROP COLUMN label, DROP COLUMN kind;

ALTER TABLE bookings ALTER COLUMN customer_id SET NOT NULL;

-- Nessuna fascia sovrapposta per lo stesso cliente: stessa definizione della 0002, ora senza eccezioni.
ALTER TABLE bookings ADD CONSTRAINT bookings_customer_no_overlap EXCLUDE USING gist (
  customer_id WITH =,
  tstzrange(starts_at, ends_at, '[)') WITH &&
) WHERE (state = 'active');

REVOKE ALL ON booking_series FROM palle_app;
DROP TABLE booking_series;
