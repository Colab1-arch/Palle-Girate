# Piano della fase 2: inizi ogni 15 minuti, «Libera il campo» e nuova interfaccia

- **Data:** 2026-12-15 (notte, lavoro in autonomia su richiesta dell'utente)
- **Ramo:** `fase-2-interfaccia` nel worktree `../PalleRotanti-fase2`, partito da `9f79319` (fase 1 finita)
- **Fonti:** spec `docs/superpowers/specs/2026-12-14-allineamento-specifiche-design.md` (§2, §7, §9), brief in
  `apps/frontend/.impeccable/surfaces/`, bozze in `apps/frontend/.impeccable/mocks/`, `apps/frontend/DESIGN.md`.
- **Vincoli dati dall'utente:** niente stack Docker né migrazioni sul database di sviluppo (i test del backend usano i
  loro database temporanei), niente push né merge in `main`, niente lavoro nella cartella della fase 1.

## Ordine di lavoro

Prima la logica (è la parte che non deve sbagliare), poi l'interfaccia dal basso verso l'alto. Ogni passo finisce con
i test verdi e un commit, così anche un lavoro interrotto resta coerente.

### A. Logica

**A1. Inizi ogni 15 minuti (M1), pacchetto condiviso.**
- `QUARTER_MINUTES = 15`. `startsForDay(date, durationMinutes, hours)`: tutti gli inizi a un quarto d'ora con la fine
  entro la chiusura (calcio 90' → ultimo 21:30, gli altri → 22:00).
- `findSlot(startsAt, duration, hours)` accetta qualsiasi quarto d'ora che ci sta (prima solo la griglia fissa).
- `consecutiveSlots` (serie, funzione spenta) segue la stessa regola: inizio a un quarto d'ora, `count` durate standard.
- `quarterRange(startsAt, endsAt, hours)` per la durata libera delle prenotazioni con etichetta.
- `proportionalPriceCents(tariffa, durata standard, minuti)`: tennis 3 h 30 = 63 €, arrotondato al centesimo.
- Le prenotazioni esistenti sono già sui quarti d'ora: nessuna migrazione dei dati.

**A2. Server.** Prenotazione del socio, prenotazione per un cliente, spostamento del socio e straordinario usano i
quarti d'ora tramite `findSlot`. Il vincolo `EXCLUDE` del database resta la garanzia contro le doppie prenotazioni.

**A3. Bacheca.** Per ogni campo e giorno l'API restituisce gli intervalli occupati (prenotato o chiuso, mai chi) e gli
inizi liberi, calcolati dal server con la stessa funzione condivisa. Il frontend non rifà la regola.

**A4. Prenotazione con etichetta a durata libera.** La richiesta passa da `slotCount` a `endsAt` (inizio e fine a un
quarto d'ora, almeno 15 minuti, entro l'orario); prezzo proposto in proporzione; nota obbligatoria se il prezzo cambia
(invariato). La scelta «Cliente» resta dietro il suo interruttore.

**A5. «Libera il campo» (M5).** `POST /api/staff/bookings/:id/release`, solo admin, solo a partita in corso.
- *Decisione:* la fine della prenotazione diventa il quarto d'ora successivo ad adesso; la fine originale resta in una
  colonna nuova `original_ends_at` (migrazione che aggiunge solo una colonna nullable). Così il vincolo contro le
  sovrapposizioni, la bacheca e l'agenda vedono subito il campo libero senza cambiare il vincolo.
- Prezzo e stato del pagamento non cambiano: resta dovuta, e se non è pagata alla nuova fine scatta lo strike come
  per ogni partita finita (il job di fine partita usa `ends_at`).
- Rifiutata se la partita non è iniziata, è già finita o mancano meno di 15 minuti (non c'è niente da liberare).
- Traccia nell'audit log come gli altri interventi dell'admin.

### B. Interfaccia (dalle bozze approvate)

1. **Fondamenta:** caratteri Saira Condensed e Atkinson Hyperlegible inclusi nel progetto (niente richieste a Google
   Fonts), colori del `DESIGN.md`, pulsanti, scelte in oro chiaro, finestre che si chiudono con X, clic sullo sfondo
   ed Esc (tranne la password temporanea).
2. **Navigazione:** intestazione verde con il menu in alto per socio e gestionale; «‹ pagina di provenienza».
3. **Socio:** bacheca a tabellone con targhette e finestrella; «Prenota» a passi; «Sposta»; «Le mie prenotazioni»;
   «Profilo» come voce del menu; accesso, cambio password e privacy.
4. **Gestionale:** «Oggi» (prima schermata), «Tabellone», «Libera il campo», «Incassa» con «Partita e debito»,
   «Clienti» e scheda, spostamento straordinario, prenotazione per un evento, «Nuovo cliente», «Non pagate»,
   «Rimborsi», stampa della tessera.

### C. Verifica
- `npm run lint`, `npm run typecheck`, `npm test` (backend con i suoi Postgres temporanei).
- Gli E2E (Playwright) girano contro lo stack Docker: **non si lanciano** stanotte per non toccare lo stack della fase 1;
  si aggiornano i testi e i selettori cambiati, e vanno rilanciati dopo.

## Decisioni prese da solo (da rivedere)
- Fine della prenotazione liberata = quarto d'ora successivo ad adesso, con `original_ends_at` per mostrare la fine di
  prima; strike alla nuova fine.
- «Partita e debito» nella finestra d'incasso: due chiamate in sequenza dal frontend, nessuna nuova API.
- Bacheca: l'API cambia forma (intervalli e inizi liberi al posto delle fasce); l'unico consumatore è il frontend.
