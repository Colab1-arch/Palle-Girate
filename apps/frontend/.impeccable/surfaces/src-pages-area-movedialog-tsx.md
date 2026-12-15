---
version: 1
slug: "src-pages-area-movedialog-tsx"
primary_target: "src/pages/area/MoveDialog.tsx"
related_targets: ["src/components/Modal.tsx"]
---

# Sposta prenotazione (finestra dall'area del socio, punto 2)

Modo: Operate. Estende il mondo della bacheca (`.impeccable/surfaces/src-pages-boardpage-tsx.md`) e i passi di
«Prenota» (`.impeccable/surfaces/src-pages-bookpage-tsx.md`). Bozza approvata il 2026-12-15:
`.impeccable/mocks/sposta.html` (1440 × 900).

## Scelte confermate dall'utente
- Finestra larga che si vede tutta, sopra «Le mie prenotazioni» scurita. Si chiude con la X grande in alto a destra,
  cliccando sullo sfondo, con Esc o con «Annulla».
- Regola per tutte le finestre dell'app (punto 2): chiusura con clic sullo sfondo e X, tranne la password temporanea,
  che si chiude solo con il suo pulsante.
- In alto il confronto: riquadro «Adesso» (bordo tratteggiato, etichetta verde «ADESSO») → riquadro «Diventa» in oro
  chiaro; se il prezzo cambia, «prima 18 €» accanto al nuovo prezzo (vale il prezzo del campo d'arrivo).
- Sotto, i tre passi compatti: Campo (5 in fila), Giorno (14 caselle con la barretta), Orario (solo inizi possibili,
  mattina, pomeriggio, sera). Si apre già su campo e giorno di adesso.
- Campo e giorno di adesso: bordo tratteggiato ed etichetta verde «ADESSO» sopra la casella, con la punta.
- Tutte le selezioni (campo, giorno, orario) in oro chiaro con bordo oro: mai verde per una scelta. Il verde pieno è
  solo per i pulsanti d'azione e la barra del riepilogo. Vale anche per «Prenota».
- In fondo «Annulla» e «Sposta qui». Nessun testo piccolo con le regole: se non si può spostare (meno di 2 ore,
  pagata) lo dice un messaggio dell'app.

## Aperto
- Messaggi quando lo spostamento non è possibile; spostamento fatto dall'ASD (motivo visibile al socio).
- Telefono (dopo).
