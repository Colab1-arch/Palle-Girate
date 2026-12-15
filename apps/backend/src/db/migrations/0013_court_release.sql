-- «Libera il campo» (fase 2, M5): a partita in corso l'admin libera il campo dal quarto d'ora successivo.
-- La fine della prenotazione si accorcia e la fine originale resta in original_ends_at, così il vincolo contro le
-- sovrapposizioni, la bacheca e l'agenda vedono subito il campo libero. Prezzo e pagamento non cambiano.
ALTER TABLE bookings ADD COLUMN original_ends_at timestamptz;
ALTER TABLE bookings ADD CONSTRAINT bookings_release_period CHECK (original_ends_at IS NULL OR original_ends_at > ends_at);

-- original_ends_at si scrive una volta sola, da «Libera il campo»: accorcia la fine di una prenotazione attiva senza
-- toccare l'inizio. Dopo, inizio e fine non cambiano più. Gli spostamenti (original_ends_at nullo) restano come prima.
CREATE FUNCTION bookings_release_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.original_ends_at IS DISTINCT FROM OLD.original_ends_at THEN
    IF NOT (OLD.original_ends_at IS NULL AND NEW.original_ends_at = OLD.ends_at AND NEW.starts_at = OLD.starts_at
            AND NEW.ends_at < OLD.ends_at AND NEW.ends_at > OLD.starts_at AND OLD.state = 'active') THEN
      RAISE EXCEPTION 'Il campo della prenotazione % non si può liberare così', OLD.id
        USING ERRCODE = 'PB002', HINT = 'Solo «Libera il campo» accorcia una prenotazione attiva, una volta';
    END IF;
  ELSIF OLD.original_ends_at IS NOT NULL
        AND (NEW.ends_at IS DISTINCT FROM OLD.ends_at OR NEW.starts_at IS DISTINCT FROM OLD.starts_at) THEN
    RAISE EXCEPTION 'La prenotazione % ha già liberato il campo: inizio e fine non cambiano più', OLD.id
      USING ERRCODE = 'PB002';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER bookings_release_guard
  BEFORE UPDATE OF starts_at, ends_at, original_ends_at ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_release_guard();

-- ends_at è già aggiornabile (0010, spostamento straordinario).
GRANT UPDATE (original_ends_at) ON bookings TO palle_app;
