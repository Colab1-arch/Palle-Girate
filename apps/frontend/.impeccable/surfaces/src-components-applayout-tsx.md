---
version: 1
slug: "src-components-applayout-tsx"
primary_target: "src/components/AppLayout.tsx"
related_targets: ["src/pages/staff/StaffLayout.tsx"]
---

# Navigazione (punto 5)

Modo: Operate. Deciso il 2026-12-15, insieme alle bozze in `.impeccable/mocks/`.

## Scelte confermate dall'utente
- La navigazione di oggi va bene nell'impianto: nessun problema segnalato su menu, ritorno o passaggio socio/gestionale.
- Menu in alto, nell'intestazione verde, sia per il socio sia per il gestionale (come nelle bozze), al posto della
  colonna laterale del gestionale.
  - Socio: «Campi liberi» (bacheca, prima schermata), «Prenota», «Le mie prenotazioni», «Profilo»; a destra lingua,
    saluto, «Esci».
  - Gestionale: «Oggi» (prima schermata), «Tabellone», «Clienti» (ricerca e nuovo cliente), «Non pagate», «Rimborsi»;
    le voci delle funzioni spente non compaiono.
- Tornare indietro: nelle pagine interne un collegamento piccolo «‹ <pagina di provenienza>» sopra il titolo (per
  esempio «‹ Oggi»), come nella bozza dell'evento. Scartati il percorso completo e il pulsante «Indietro».
- Le finestre si chiudono con X, clic sullo sfondo ed Esc (tranne la password temporanea).
