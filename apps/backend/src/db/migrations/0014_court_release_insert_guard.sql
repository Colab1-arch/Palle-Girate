-- «Libera il campo» (0013): original_ends_at nasce solo accorciando una prenotazione attiva, mai all'inserimento.
-- Senza questo controllo il ruolo dell'applicazione, che inserisce tutte le colonne, potrebbe creare una prenotazione
-- già «liberata», con una fine originale mai esistita. Vale per ogni ruolo; il ripristino di un backup non ne risente,
-- perché pg_restore crea i trigger dopo aver caricato i dati.
CREATE FUNCTION bookings_release_insert_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.original_ends_at IS NOT NULL THEN
    RAISE EXCEPTION 'Una nuova prenotazione non può avere già liberato il campo'
      USING ERRCODE = 'PB002', HINT = 'original_ends_at si scrive solo con «Libera il campo»';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER bookings_release_insert_guard
  BEFORE INSERT ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_release_insert_guard();
