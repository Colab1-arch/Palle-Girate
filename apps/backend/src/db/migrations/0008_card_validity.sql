-- Validità annuale della tessera (spec allineamento): primo e ultimo giorno validi, in ora di Roma.
-- NULL solo per le tessere in attesa di attivazione.
ALTER TABLE cards
  ADD COLUMN valid_from  date,
  ADD COLUMN valid_until date;

-- Le tessere già esistenti valgono un anno dal giorno di attivazione (o di creazione, se manca), meno un giorno.
-- Coincide con cardValidUntil di @palle/shared tranne che per un inizio il 29 febbraio, assente nei dati del 2026.
UPDATE cards
   SET valid_from  = d.day,
       valid_until = (d.day + interval '1 year')::date - 1
  FROM (SELECT id, (COALESCE(activated_at, created_at) AT TIME ZONE 'Europe/Rome')::date AS day FROM cards) AS d
 WHERE cards.id = d.id
   AND cards.status <> 'pending';

ALTER TABLE cards
  ADD CONSTRAINT cards_validity_range
    CHECK ((valid_from IS NULL) = (valid_until IS NULL) AND (valid_until IS NULL OR valid_until >= valid_from)),
  ADD CONSTRAINT cards_validity_when_valid
    CHECK (status NOT IN ('active', 'blocked') OR valid_until IS NOT NULL);

GRANT UPDATE (valid_from, valid_until) ON cards TO palle_app;
