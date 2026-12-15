---
version: 1
slug: "src-pages-staff-paydialog-tsx"
primary_target: "src/pages/staff/PayDialog.tsx"
related_targets: []
---

# Gestionale: finestra «Incassa»

Modo: Operate. Stesso mondo di «Oggi». Bozza approvata il 2026-12-15: `.impeccable/mocks/incasso.html` (1440 × 900).

## Scelte confermate dall'utente
- Finestra sopra «Oggi»: cliente e partita in alto; se il cliente ha un debito, due riquadri da scegliere con
  l'importo grande: «Solo la partita di oggi» e «Partita e debito» (che spiega il totale e lo strike tolto); la scelta
  in oro chiaro; «Pagamento: in contanti»; pulsante «Incassato · <importo>».
- Senza debito: solo l'importo della partita.
- Logica da segnalare: «Partita e debito» sono le due operazioni di oggi (incasso della partita e «Salda tutto»)
  fatte insieme dal frontend.

## Deciso con l'utente (2026-12-15): niente modifiche alla logica
- «Partita e debito» = «Incassa» della partita e poi «Salda tutto», due operazioni di oggi fatte dal frontend.
- «Lo strike si toglie» compare solo se il debito contiene multe (partite finite non pagate), non per sole
  cancellazioni tardive.
- Se la seconda operazione fallisce, la finestra lo dice: «Incassati … € della partita; il debito di … € non è stato
  saldato, riprova».
