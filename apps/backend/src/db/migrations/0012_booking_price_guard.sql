-- Il prezzo originario resta conservato (spec allineamento, anti-obiettivi): il GRANT UPDATE (price_cents) della 0011
-- serve solo al cambio di prezzo dell'admin (E7), ammesso per le prenotazioni con etichetta attive e da pagare.
-- Il database rifiuta ogni altro cambio, qualunque sia il ruolo che lo tenta.
CREATE FUNCTION bookings_price_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.price_cents IS DISTINCT FROM OLD.price_cents
     AND NOT (OLD.customer_id IS NULL AND OLD.state = 'active' AND OLD.payment_state = 'due') THEN
    RAISE EXCEPTION 'Il prezzo della prenotazione % non si può cambiare', OLD.id
      USING ERRCODE = 'PB001',
            HINT = 'Solo le prenotazioni con etichetta attive e da pagare cambiano prezzo';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER bookings_price_guard
  BEFORE UPDATE OF price_cents ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_price_guard();
