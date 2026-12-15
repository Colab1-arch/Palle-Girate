---
name: Palle Girate
description: Prenotazione dei campi del circolo, per i soci e per il gabbiotto.
colors:
  verde-campo: "#043725"
  verde-tabellone: "#0a4430"
  crema: "#fbf1d6"
  carta: "#fffaf0"
  filo-carta: "#e3d8b8"
  salvia: "#93a670"
  oro-targa: "#e2a93b"
  oro-chiaro: "#f6e2b0"
  inchiostro-oro: "#2b1d00"
  oro-scuro: "#7a5a12"
  muschio: "#3d5a45"
  chiodino: "#8f7f57"
  mattone: "#7f1d12"
  rosa-mattone: "#f6d5d0"
  bordo-mattone: "#c9776b"
  pagata-bg: "#d9efd0"
  pagata-fg: "#14532d"
  chiuso-bg: "#e2e5e9"
  chiuso-fg: "#374151"
typography:
  display:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "40px"
    fontWeight: 800
    lineHeight: 1
  headline:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1
  title:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "20px"
    fontWeight: 800
    lineHeight: 1.1
  figure:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1
  plate:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1.1
  body:
    fontFamily: "Atkinson Hyperlegible, Verdana, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.4
  body-strong:
    fontFamily: "Atkinson Hyperlegible, Verdana, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.2
  label:
    fontFamily: "Atkinson Hyperlegible, Verdana, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.07em"
rounded:
  targa: "6px"
  tasto: "10px"
  casella: "12px"
  pannello: "16px"
  finestra: "18px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "22px"
  pagina: "40px"
components:
  button-primary:
    backgroundColor: "{colors.verde-campo}"
    textColor: "{colors.crema}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.tasto}"
    padding: "11px 22px"
  button-secondary:
    backgroundColor: "{colors.carta}"
    textColor: "{colors.verde-campo}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.tasto}"
    padding: "11px 22px"
  button-gold:
    backgroundColor: "{colors.oro-targa}"
    textColor: "{colors.inchiostro-oro}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.tasto}"
    padding: "10px 22px"
  button-danger:
    backgroundColor: "#ffffff"
    textColor: "{colors.mattone}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.tasto}"
    padding: "11px 20px"
  choice:
    backgroundColor: "#ffffff"
    textColor: "{colors.verde-campo}"
    rounded: "{rounded.tasto}"
    padding: "9px 14px"
  choice-selected:
    backgroundColor: "{colors.oro-chiaro}"
    textColor: "{colors.verde-campo}"
    rounded: "{rounded.tasto}"
    padding: "9px 14px"
  plate:
    backgroundColor: "{colors.crema}"
    textColor: "{colors.verde-campo}"
    typography: "{typography.plate}"
    rounded: "{rounded.targa}"
    padding: "9px 5px 3px"
  plate-mine:
    backgroundColor: "{colors.oro-chiaro}"
    textColor: "{colors.verde-campo}"
    typography: "{typography.plate}"
    rounded: "{rounded.targa}"
    padding: "9px 5px 3px"
  plate-no-show:
    backgroundColor: "{colors.rosa-mattone}"
    textColor: "{colors.mattone}"
    typography: "{typography.plate}"
    rounded: "{rounded.targa}"
    padding: "9px 5px 3px"
  plate-event:
    backgroundColor: "{colors.salvia}"
    textColor: "{colors.verde-campo}"
    typography: "{typography.plate}"
    rounded: "{rounded.targa}"
    padding: "9px 5px 3px"
  board-panel:
    backgroundColor: "{colors.verde-campo}"
    textColor: "{colors.crema}"
    rounded: "{rounded.pannello}"
    padding: "12px 20px 26px"
  step-card:
    backgroundColor: "{colors.carta}"
    textColor: "{colors.verde-campo}"
    rounded: "{rounded.pannello}"
    padding: "16px 18px"
  field:
    backgroundColor: "#ffffff"
    textColor: "{colors.verde-campo}"
    typography: "{typography.body}"
    rounded: "{rounded.casella}"
    padding: "8px 14px"
  summary-bar:
    backgroundColor: "{colors.verde-campo}"
    textColor: "{colors.crema}"
    rounded: "{rounded.casella}"
    padding: "12px 14px 12px 18px"
  dialog:
    backgroundColor: "{colors.crema}"
    textColor: "{colors.verde-campo}"
    rounded: "{rounded.finestra}"
    padding: "22px 26px"
  header:
    backgroundColor: "{colors.verde-campo}"
    textColor: "{colors.crema}"
    height: "72px"
    padding: "0 40px"
  nav-item-active:
    backgroundColor: "{colors.crema}"
    textColor: "{colors.verde-campo}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.tasto}"
    padding: "10px 16px"
---

# Design System: Palle Girate

<!-- Ricavato il 2026-12-15 dalle bozze approvate in `.impeccable/mocks/` (1440 × 900), prima del codice. Le scelte di
ogni pagina sono nei brief di `.impeccable/surfaces/`. Quando il nuovo aspetto sarà nel codice, rifare
`/impeccable document` per allineare i valori a quelli veri. -->

## Overview

**Creative North Star: "Il tabellone del circolo"**

L'app è la bacheca verde appesa al gabbiotto: un pannello scuro con i campi in righe e le ore in colonne, e su di esso
le partite come targhette crema appese a un chiodino. Chi guarda capisce in un colpo d'occhio cosa è libero, cosa è
suo e cosa è già andato. Tutto il resto dell'app (passi di «Prenota», finestre, liste del gestionale) è carta crema
posata accanto al tabellone, con bordi netti e testo grande.

La densità è una via di mezzo: abbastanza ricca da vedere una giornata intera di cinque campi senza scorrere, abbastanza
grande da leggerla a ogni età. Il colore porta significato, non decorazione: il verde è il circolo e le azioni, l'oro
chiaro è sempre la scelta di chi usa l'app, il rosso mattone è sempre un problema da risolvere. Nessuna sfumatura,
nessuna immagine di repertorio, nessun effetto vetro: il carattere viene dalle targhette, dai chiodini e dai titoli
condensati in maiuscolo.

Gli stessi pezzi servono il socio (bacheca, «Prenota», «Sposta») e il gabbiotto («Oggi», «Tabellone», finestre di
incasso e di «Libera il campo»): l'admin vede la giornata come i soci, con in più nomi, pagamenti e azioni.

**Key Characteristics:**
- Pannello verde del tabellone con targhette crema appese a un chiodino.
- Titoli in Saira Condensed maiuscolo; testo e pulsanti in Atkinson Hyperlegible.
- Oro chiaro con bordo oro per ogni scelta e per «la tua» partita, mai per altro.
- Stato sempre scritto in parole sulla targhetta, mai affidato al solo colore.
- Pulsanti, caselle e riquadri solidi e chiari: bordo di 2 px, testo in grassetto, angoli poco arrotondati.

## Colors

Una palette di circolo: un verde profondo, una crema calda, la salvia del logo e un oro da targa, più due colori di
servizio (mattone per i problemi, verde chiaro per il pagato).

### Primary
- **Verde campo** (#043725): intestazione, pannello del tabellone, pulsanti principali, barre di riepilogo, testo. È il
  colore del logo e del circolo.
- **Verde tabellone** (#0a4430): il fondo delle corsie dentro il pannello e il suo bordo interno; dà profondità al
  tabellone senza ombre.

### Secondary
- **Oro targa** (#e2a93b): la linea di «adesso», il bordo delle scelte, il pulsante d'azione finale nelle barre di
  riepilogo verdi, il tratteggio dello spazio libero selezionato.
- **Oro chiaro** (#f6e2b0): il fondo di ogni scelta (campo, giorno, orario) e della targhetta «la tua».
- **Inchiostro oro** (#2b1d00) e **Oro scuro** (#7a5a12): testo sopra l'oro targa e piccoli testi su fondo oro chiaro.

### Tertiary
- **Salvia** (#93a670): le targhette degli eventi e la barretta della giornata nelle caselle dei giorni. Solo superfici
  e accenti, mai testo.
- **Mattone** (#7f1d12), **Rosa mattone** (#f6d5d0), **Bordo mattone** (#c9776b): non presentato, «Libera il campo»,
  errori. Sempre insieme alla parola che spiega il problema.
- **Pagata** (#d9efd0 / #14532d): l'etichetta «Pagata» sulle targhette del gabbiotto.

### Neutral
- **Crema** (#fbf1d6): fondo di tutte le pagine e delle finestre, fondo delle targhette, testo sul verde.
- **Carta** (#fffaf0): riquadri dei passi, pulsanti secondari, riquadri di informazione.
- **Filo carta** (#e3d8b8): bordi dei riquadri carta e linee di separazione.
- **Muschio** (#3d5a45): testi secondari (sottotitoli, etichette dei gruppi, note brevi).
- **Chiodino** (#8f7f57): il chiodino delle targhette.
- **Chiuso** (#e2e5e9 / #374151): campi chiusi per manutenzione, dove la funzione è accesa.

### Named Rules
**The One Gold Rule.** L'oro chiaro con il bordo oro significa una cosa sola: «è tuo» o «l'hai scelto tu». Ogni
selezione (campo, giorno, orario, campo nella prenotazione per un evento) è oro chiaro; nessuna selezione è mai verde.

**The Word Beside Colour Rule.** Ogni stato ha la sua parola sulla targhetta («Prenotato», «Da pagare», «Non
presentato», «Passato»): il colore la rafforza, non la sostituisce. Le coppie di colori restano verificate WCAG AA.

## Typography

**Display Font:** Saira Condensed (con Arial Narrow)
**Body Font:** Atkinson Hyperlegible (con Verdana)

**Character:** Saira Condensed dà la voce del tabellone: titoli in maiuscolo, orari e prezzi stretti e decisi come su
una targa. Atkinson Hyperlegible porta il testo e i pulsanti, pensata per essere leggibile da tutti.

### Hierarchy
- **Display** (800, 40px, 1, maiuscolo): il titolo della pagina («Prenota un campo», «Oggi»).
- **Headline** (800, 22px, 1, maiuscolo): titoli dei riquadri e dei passi numerati, nomi dei campi nel tabellone.
- **Title** (800, 20px, 1.1, maiuscolo per i campi): nomi dei campi nelle scelte, nomi nelle liste del gabbiotto.
- **Figure** (800, 24–26px, 1): orari e importi in evidenza (riepiloghi, finestrella, debiti).
- **Plate** (700, 14px, 1.1; riga sotto 600, 13px): testo delle targhette sul tabellone.
- **Body** (400, 17px, 1.4): testo normale.
- **Body strong** (700, 18px, 1.2): pulsanti, voci del menu, campo e prezzo nella finestrella della bacheca.
- **Label** (700, 13px, 0.07em, maiuscolo): etichette sopra i campi e dei gruppi («MATTINA», «INIZIO»).

### Named Rules
**The One Font Per Phrase Rule.** Una frase che va letta insieme usa un solo carattere: «Bocce · 10 €» è tutto Atkinson
grassetto, mai spezzato fra due caratteri.

**The No Small Print Rule.** Niente testo sotto i 13 px e niente regole in piccolo sotto i pulsanti: le regole le dice
l'app con un messaggio quando servono.

## Layout

Le bozze sono pensate per il PC con mouse e tastiera (1440 × 900); il telefono deve funzionare ma si cura dopo. In codice
la base resta 18 px (112,5 %): i valori in px di questo documento vengono dalle bozze e si riportano in rem.

- **Pagina:** margini laterali di 40 px, intestazione verde alta 64–72 px, titolo della pagina subito sotto.
- **Tabellone:** una colonna fissa di 140–150 px per i nomi dei campi, poi le ore dalle 8 alle 23 in proporzione; una riga
  per campo, alta 74–96 px; linea di «adesso» per tutta l'altezza con l'orario in un'etichetta oro in basso.
- **Passi:** tre riquadri affiancati e numerati, visibili insieme («Prenota»: 290 px, 410 px, il resto). Il riepilogo
  verde sta in fondo all'ultimo riquadro.
- **Finestre:** larghe quanto serve per vedere tutto senza scorrere (900–1100 px), centrate sopra la pagina scurita.
- **Ritmo:** spazi di 6, 8, 12, 16, 22 px; 40 px solo ai margini della pagina.

### Named Rules
**The Whole Day Rule.** Una giornata dei cinque campi si vede intera sul PC, senza scorrere in orizzontale.

## Elevation & Depth

Il sistema è piatto. La profondità del tabellone viene dal colore (verde campo fuori, verde tabellone nelle corsie) e
da un bordo interno di 5 px; le targhette sono appese, non sollevate: le distingue il chiodino, non un'ombra. L'unica
ombra vera è quella della finestra sopra la pagina scurita.

### Shadow Vocabulary
- **Finestra** (`box-shadow: 0 24px 60px rgba(0,0,0,.45)`), con lo sfondo scurito `rgba(4,55,37,.62)`.
- **Bordo interno del tabellone** (`box-shadow: inset 0 0 0 5px #0a4430`).
- **Bordo della scelta** (`box-shadow: inset 0 0 0 1px #e2a93b` oltre al bordo di 2 px oro) e della targhetta «la tua»
  (`inset 0 0 0 3px #e2a93b`).

### Named Rules
**The Hung Not Lifted Rule.** Le targhette non hanno ombre: stanno sul tabellone grazie al chiodino (8 px, colore
chiodino, metà sopra il bordo).

## Shapes

Angoli poco arrotondati e regolari: 6 px per le targhette, 10 px per pulsanti e scelte, 12 px per caselle di testo e
barre di riepilogo, 16 px per pannelli e riquadri dei passi, 18 px per le finestre. I bordi sono di 2 px pieni (verde
per ciò che si preme, filo carta per i riquadri); il tratteggio ha due soli significati: «adesso» nella finestra di
spostamento e lo spazio libero (anche «Altro giorno…»).

## Components

### Buttons
Solidi e chiari: si capisce subito cosa si preme.
- **Shape:** angoli di 10 px, bordo di 2 px.
- **Primary:** verde campo con testo crema (11px 22px). Uno solo per schermata o finestra.
- **Gold:** oro targa con inchiostro oro, solo dentro una barra di riepilogo verde («Prenota», «Crea prenotazione»).
- **Secondary:** carta con bordo e testo verde («Annulla», «Incassa» nelle liste secondarie).
- **Danger:** bianco con bordo e testo mattone («Libera il campo»).
- **Hover / Focus:** contorno di 3 px verde campo staccato di 2 px su ogni elemento cliccabile.

### Chips
- **Choice:** caselle dei campi, dei giorni e degli orari: bianco con bordo verde di 2 px.
- **Selected:** oro chiaro con bordo oro (The One Gold Rule).
- **Full / Disabled:** opacità 0.45 con la parola che spiega («pieno»).
- **Current:** bordo tratteggiato con l'etichetta verde «ADESSO» sopra la casella, con la punta (finestra «Sposta»).
- **Day tile:** numero e giorno della settimana, sotto una barretta della giornata 8–23 in salvia con le parti
  prenotate in verde campo.

### Cards / Containers
- **Board panel:** verde campo, angoli di 16 px, bordo interno verde tabellone, testo crema.
- **Step card:** carta con bordo filo carta di 2 px, angoli di 16 px, titolo con il numero del passo in un cerchio verde.
- **List panel del gabbiotto:** oro chiaro con bordo oro per «Da incassare», rosa con bordo mattone per «Non
  presentati»; righe bianche con ora in Saira, nome in grassetto e azioni a destra.

### Inputs / Fields
- **Style:** bianco, bordo verde di 2–3 px, angoli di 12 px.
- **Search:** alta 56–58 px; a sinistra un blocco verde campo pieno con «CERCA» in Saira crema, che separa netto
  l'etichetta dal testo cercato; a destra la × per svuotare. I risultati compaiono sotto mentre si scrive, con la
  parte trovata in oro chiaro.
- **Label:** etichetta in maiuscolo sopra il campo; «facoltativo» o «obbligatoria se…» accanto, in muschio o oro scuro.
- **Stepper dell'orario:** valore in Saira 800 con frecce ‹ › in quadratini bordati; si muove di un quarto d'ora.

### Navigation
- **Intestazione:** verde campo, marchio «PALLE GIRATE» in Saira 800 maiuscolo, voci in Atkinson grassetto (socio: Campi liberi, Prenota, Le mie prenotazioni, Profilo; gestionale: Oggi, Tabellone,
  Clienti, Non pagate, Rimborsi); la voce
  attiva è crema con testo verde; a destra lingua, saluto ed «Esci» bordato.
- **Ritorno:** nelle pagine interne un collegamento piccolo «‹ Oggi» (il nome della pagina di provenienza) sopra il
  titolo.
- **Collegamenti nel pannello verde:** solo testo in Saira maiuscolo crema con «→», senza bordo né sottolineatura.

### Plate (signature)
La targhetta di una partita sul tabellone: posizione e larghezza in proporzione a inizio e durata, alta quanto la corsia
meno 16 px, chiodino al centro in alto. Prima riga lo stato o il nome («Prenotato», «Rossi M.»), seconda riga inizio e
fine. Varianti: crema (prenotato o pagata), oro chiaro con bordo oro di 3 px (la tua), rosa con banda mattone a sinistra
(non presentato), crema con banda oro a sinistra (da pagare), salvia (evento), crema sbiadita con solo «Passato»
centrato (passata).

### Slot popover (signature)
La finestrella che si apre al clic su uno spazio libero della bacheca: larga 280 px, crema, attaccata all'orario
cliccato. Prima riga: frecce ‹ › e l'orario in Saira 800 24 px; seconda riga: «Campo · prezzo» in Atkinson grassetto
e il pulsante «Prenota». Lo spazio libero è evidenziato per intero con un tratteggio oro, non segue il mouse.

### Dialog
Crema, angoli di 18 px, titolo in Display ridotto (32 px), X bordata da 44 px in alto a destra. Si chiude con X, clic
sullo sfondo ed Esc; fa eccezione la password temporanea. In fondo i pulsanti a destra, con l'azione principale per
ultima.

## Do's and Don'ts

### Do:
- **Do** usare l'oro chiaro con il bordo oro per ogni scelta e per «la tua» partita.
- **Do** scrivere lo stato in parole su ogni targhetta e su ogni casella non disponibile.
- **Do** mostrare inizio e fine su ogni targhetta, tranne quelle passate (solo «Passato», centrato).
- **Do** evidenziare per intero lo spazio libero cliccato, con il tratteggio oro, e aprire la finestrella attaccata
  all'orario.
- **Do** tenere i chiodini pieni e visibili (8 px), mai tagliati dal bordo della targhetta.
- **Do** mettere a confronto «Adesso» e «Diventa» quando si cambia qualcosa di esistente.

### Don't:
- **Don't** usare il verde pieno per una selezione: il verde pieno è per le azioni e le barre di riepilogo.
- **Don't** far seguire il mouse a riquadri o suggerimenti sul tabellone.
- **Don't** aggiungere testo in piccolo sotto i pulsanti o nelle finestrelle.
- **Don't** spezzare una frase come «Bocce · 10 €» fra due caratteri.
- **Don't** deformare le targhette (centrate a due livelli, altezze diverse dalla corsia).
- **Don't** mettere collegamenti sottolineati, pulsanti bordati o miniature vistose dentro il pannello verde.
- **Don't** dare all'oro un significato nuovo: resta per la scelta e «la tua», la linea di «adesso» e il pulsante finale
  dentro la barra di riepilogo verde.
