---
version: 1
slug: "src-pages-boardpage-tsx"
primary_target: "src/pages/BoardPage.tsx"
related_targets: ["src/pages/board/AvailabilityTable.tsx","src/pages/board/BookingDialog.tsx"]
---

# Bacheca del socio («Campi liberi»)

Modo: Operate. Fase 2 dell'allineamento alle specifiche (M1 inizi ogni 15 minuti, punto 7 prima schermata dopo
l'accesso). Bozza approvata dall'utente il 2026-12-15: `.impeccable/mocks/mix-k.html` (1440 × 900).

## Scopo e pubblico
- Prima schermata del socio dopo l'accesso (punto 7) e bacheca pubblica senza accesso (senza le parti personali).
- Compito: vedere a colpo d'occhio quali campi sono liberi oggi o nei prossimi 14 giorni e prenotare con un clic.
- Ottimizzata per PC (1440 px e oltre) per la presentazione al cliente; sul telefono deve funzionare, la cura mobile
  viene dopo (decisione dell'utente del 2026-12-15).

## Scelte confermate dall'utente
- Intestazione verde piena con logo, menu (Campi liberi, Prenota, Le mie prenotazioni), lingua, saluto, Esci.
- 14 giorni come linguette con il numero grande; oggi in verde pieno.
- Pannello verde scuro (il tabellone del circolo): un campo per riga, ore dalle 8 alle 23 in colonne, quarti d'ora
  come linee sottili. Ore passate più scure.
- Targhette crema appese con un chiodino intero (capocchia sul bordo in alto, né sporgente né appena accennata).
- Ogni targhetta riporta lo stato e l'orario di inizio e di fine: «Prenotato», «La tua», «In corso», con gli orari
  (60 min: inizio e «–fine» su due righe; 90 min: una riga). Le partite passate dicono solo «Passato», centrato.
- «La tua»: oro chiaro con bordo oro, d'impatto ma non fuori luogo (l'oro pieno con anello verde era troppo forte).
- Spazio libero: al passaggio del mouse si illumina tutto insieme, fermo (niente che segue il mouse: dava fastidio).
- Clic su uno spazio libero: finestrella minima agganciata alla fascia cliccata, che in corsia diventa oro.
  Riga 1: frecce ‹ › che spostano l'inizio di 15 minuti e l'orario «17:30 – 18:30» nel carattere stretto.
  Riga 2: «Bocce · 10 €» in grassetto nel carattere del testo, e il pulsante «Prenota». Nessun testo piccolo.
  Si chiude cliccando fuori (e con Esc).
- Regola delle 2 ore e pagamento al gabbiotto: nel messaggio dopo la prenotazione, non nella finestrella.
- Linea dell'ora attuale su tutti i campi, con l'ora in fondo.
- Colonna a destra «Le tue partite»: indicatore «2 su 3», schede oro chiaro con chiodino (Sposta, Cancella; sulla
  partita non più cancellabile gratis «Paga al gabbiotto prima di entrare») e pulsante «Prenota un campo».
- Caratteri: Saira Condensed per titoli, nomi dei campi, orari e prezzi grandi; Atkinson Hyperlegible per il testo e
  i pulsanti. Palette del logo (#043725, #FBF1D6, #93A670) più l'oro #E2A93B / #F6E2B0 per «La tua».

## Scartato durante le prove
- Riquadro che segue il mouse a scatti di 15 minuti (fastidioso).
- Finestrella con la griglia di tutti gli orari (troppo grande).
- Targhette centrate a due livelli di mix-f («deformate»).
- Finestrelle con il testo piccolo delle regole o con nome del campo e prezzo in caratteri diversi.

## Aperto
- Bacheca senza accesso: stessa griglia senza «La tua» e senza la colonna a destra (da confermare).
- Comportamento sul telefono (dopo).
- «Prenota», «Sposta prenotazione» e area del socio nello stesso stile: prossimi passi.

## Direction contract
THESIS: la bacheca è il tabellone del circolo: una lavagna verde dove le partite sono targhette appese e la tua è
d'oro; rifiuta l'elenco di schede e pulsanti-orario delle app di prenotazione.
OWN-WORLD: pannello verde #043725 su fondo crema #FBF1D6; targhette crema con chiodino, «La tua» oro chiaro #F6E2B0
con bordo #E2A93B; salvia solo per linee e bordi; Saira Condensed maiuscolo per titoli e nomi dei campi, orari nel
condensato, testo in Atkinson Hyperlegible.
STORY: il socio vede subito i buchi liberi di ogni campo e le sue partite in oro, clicca un buco, sceglie l'inizio
con le frecce e prenota; a destra tiene d'occhio quante prenotazioni gli restano.
FIRST VIEWPORT: intestazione verde; titolo «Campi liberi oggi» con la data; linguette dei 14 giorni; pannello verde
largo circa 1090 px con 5 corsie dalle 8 alle 23 e la linea dell'ora; colonna destra di circa 250 px con le tue
partite e il pulsante principale «Prenota un campo»; l'azione primaria è il clic su uno spazio libero.
FORM: fusione del candidato 4 assegnato (album delle figurine: fumetto sullo spazio libero, intestazione piena) con
il candidato 1 (tabellone del circolo: pannello, targhette, colonna destra), scelta dall'utente; seed:798308c6870ce9aa
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
