---
version: 1
slug: "src-pages-staff-specialeventpage-tsx"
primary_target: "src/pages/staff/SpecialEventPage.tsx"
related_targets: []
---

# Gestionale: «Prenotazione per un evento» (prenotazione con etichetta, E7)

Modo: Operate. Stesso mondo di «Oggi» e del tabellone (`.impeccable/surfaces/src-pages-staff-agendapage-tsx.md`).
Bozze approvate il 2026-12-15: `.impeccable/mocks/etichetta.html` (per un evento) e
`.impeccable/mocks/etichetta-cliente.html` (a nome di un cliente), 1440 × 900. Si apre da «Oggi».

## Scelte confermate dall'utente
- Uso: eventi speciali (il TG che viene, un compleanno…). La pagina si chiama «Prenotazione per un evento».
- Un solo campo per prenotazione: un evento su più campi si fa con più prenotazioni (scartata la pagina a più campi).
- Riquadro 1 «Evento e giorno»: «Per chi» Evento / Cliente; con Evento il nome dell'evento (testo libero, ogni
  volta, non è un elenco salvato); con Cliente la ricerca del cliente, poi riquadro oro chiaro con nome, tessera,
  scadenza e «Cambia», e il nome dell'evento facoltativo come nota; giorni a caselle più «Altro…» (oltre 14 giorni).
- Riquadro 2 «Campo e orario»: tabellone del giorno con i 5 campi (prenotate in crema, la scelta in oro chiaro con
  il nome); clic sulla riga di un campo per sceglierlo; riga con Inizio e Fine a frecce ‹ › di un quarto d'ora e
  durata; «Prezzo» unico proposto in proporzione alla tariffa e modificabile; «Nota sul prezzo» obbligatoria solo se
  il prezzo cambia; riepilogo verde con «Crea prenotazione» in oro.
- In fase 1 la scelta «Cliente» è una funzione spenta (spec §5, «resta solo l'etichetta»): con l'interruttore spento
  il riquadro 1 mostra solo il nome dell'evento; la variante cliente vale quando si accende.
- Il pulsante in «Oggi» va rinominato di conseguenza («Prenotazione per un evento»).

## Aperto
- Telefono (dopo).
