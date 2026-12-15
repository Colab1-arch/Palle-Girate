---
version: 1
slug: "src-pages-staff-agendapage-tsx"
primary_target: "src/pages/staff/AgendaPage.tsx"
related_targets: ["src/pages/staff/StaffLayout.tsx"]
---

# Gestionale: «Oggi» e «Tabellone» (punto 6)

Modo: Operate. Stesso mondo della bacheca del socio (`.impeccable/surfaces/src-pages-boardpage-tsx.md`).
Bozze approvate il 2026-12-15: `.impeccable/mocks/gabbiotto-oggi.html` (prima schermata dell'admin) e
`.impeccable/mocks/tabellone-gabbiotto.html` (la giornata intera), 1440 × 900.

## Scelte confermate dall'utente
- Due pagine affiancate nel menu: «Oggi» (le cose per lavorare, prima schermata) e «Tabellone» (tutto).
- Priorità al gabbiotto: prima chi deve pagare per andare a giocare, poi chi non si è presentato oggi.
- «Oggi», dall'alto: titolo con data e ora; grande casella «Cerca» (nome, cognome o tessera) con «+ Nuovo cliente»,
  «Prenotazione con etichetta», «+ Prenota per un cliente»; pannello verde «Adesso in campo» con i 5 campi a
  targhette (libero fino a…, poi chi; occupato: chi e stato; non presentato in rosa con «Libera il campo»);
  sotto tre riquadri: «Da incassare prima di giocare» (oro, «Incassa» per riga), «Non presentati oggi» (rosso,
  «Incassa» e, se in corso, «Libera il campo»), «Debiti aperti» con il collegamento a «Non pagate».
- Collegamento al tabellone: solo testo «TABELLONE DELLA GIORNATA →» in alto a destra del pannello verde, in Saira
  maiuscolo, colore crema. Scartati: link sottolineato, pulsante bordato, tabellone in miniatura, pulsante
  «Apri il tabellone» sopra la ricerca.
- «Tabellone»: pannello verde a tutta larghezza come la bacheca; targhette diverse per stato: pagata (crema,
  etichetta verde), da pagare (banda e etichetta oro), non presentato (rosa, banda rossa), etichetta (salvia);
  passate sbiadite; linea oro di adesso; legenda in alto; cambio giorno e «+ Prenota per un cliente».
  Risolve i «riquadri tutti uguali» dell'agenda di oggi.

## Aperto
- Menu del gestionale (punto 5): provvisorio Oggi, Tabellone, Clienti, Non pagate, Rimborsi.
- Dettaglio al clic su una targhetta; giorni futuri e passati nel tabellone.
