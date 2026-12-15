---
version: 1
slug: "src-pages-staff-unpaidpage-tsx"
primary_target: "src/pages/staff/UnpaidPage.tsx"
related_targets: ["src/pages/staff/NewCustomerPage.tsx","src/pages/staff/RefundsPage.tsx","src/pages/staff/CardPrintPage.tsx"]
---

# Gestionale: «Nuovo cliente», «Non pagate», «Rimborsi», stampa della tessera

Modo: Operate. Bozze del 2026-12-15 (l'utente ha chiesto di completarle da solo): `.impeccable/mocks/nuovo-cliente.html`,
`nuovo-cliente-fatto.html`, `non-pagate.html`, `rimborsi.html`, `stampa-tessera.html` (1440 × 900).

## Scelte
- Nuovo cliente: «‹ Clienti»; riquadro «Dati del cliente» a due colonne (nome, cognome, nascita, telefono
  facoltativo, email «serve per entrare nell'app», lingua a scelta oro chiaro), «Annulla» e «Crea il cliente»;
  a destra pannello verde «Cosa succede dopo» in tre punti.
- Cliente creato: fascia verde con nome, tessera e scadenza; accanto la password temporanea grande (riquadro carta
  con bordo verde, non oro) con «Si vede una sola volta: consegnala ora al cliente»; poi «Stampa la tessera»,
  «Apri la scheda», «+ Nuovo cliente». Non si chiude per sbaglio (è l'eccezione delle finestre).
- Non pagate: tre numeri in alto (da incassare in mattone, clienti, tessere bloccate); una riga per prenotazione con
  cliente (strike e blocco sotto), partita, importo, motivo («Partita non pagata» mattone, «Cancellazione tardiva»
  neutra, «Evento» salvia), «Incassa» e «Avvisa» o «Avvisato il …».
- Rimborsi: spiegazione in una riga, totale da restituire, righe con motivo («Chiusura del campo» grigio,
  «Cancellazione straordinaria» neutra), «Apri la scheda» e «Rimborsato» con conferma «Hai restituito i contanti?».
- Stampa: anteprima grande della tessera bianca con fascia verde, marchio, nome, numero e data di nascita (spec
  §7.1: niente QR, email né scadenza); accanto
  istruzioni e «Stampa».
- Etichette di stato che non sono una scelta: mai in oro chiaro.
