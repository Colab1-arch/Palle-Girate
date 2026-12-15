# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Soci dell'ASD Palle Girate** (di tutte le età, confermato il 2026-12-15). Dal telefono guardano quali campi sono
  occupati e prenotano da soli. Per molti basta vedere la bacheca: le note Q&A dicono che vedere i campi occupati
  conta più che prenotare dal telefono. Gli utenti vanno dai ragazzi agli anziani, quindi serve una via di mezzo tra
  semplice e leggibile da una parte e compatto e veloce dall'altra.
- **Visitatori senza account o senza tessera valida**, anche stranieri: consultano la bacheca senza accedere e non
  prenotano.
- **Admin al gabbiotto**: un solo account condiviso da chi lavora al campo (il titolare o un'altra persona). Lavora su
  un **PC con mouse e tastiera** (confermato il 2026-12-15). Ha davanti l'agenda del giorno, crea i clienti con la
  tessera, prenota per chi arriva di persona, incassa i contanti e controlla presenze e pagamenti.

## Product Purpose

La web app sostituisce le prenotazioni fatte per telefono o al bar del paese, che causano errori e doppie
prenotazioni. Raccoglie in un solo posto la disponibilità di 5 campi (1 calcio, 2 tennis, 1 pallacanestro, 1 bocce) e
le prenotazioni. È un successo se nessun campo viene prenotato due volte, se i soci prenotano da soli senza errori e se
al gabbiotto si capisce a colpo d'occhio chi gioca, dove e se ha pagato.

## Positioning

È lo strumento interno di una piccola ASD di paese, non una piattaforma di prenotazione generica: ci sono le sue regole
precise (tessera annuale fatta di persona, pagamento in contanti al gabbiotto, strike e blocco a 2 mancati pagamenti,
14 giorni di anticipo, al massimo 3 prenotazioni attive) e il suo modo di lavorare (una persona al campo controlla
presenze e pagamenti).

## Operating Context

- Tutto avviene dentro l'app: niente email, SMS o Telegram. Gli avvisi al cliente (pagamento, interventi dell'ASD)
  compaiono nella sua area.
- I pagamenti sono solo in contanti al gabbiotto, prima di entrare in campo. La quota della tessera (5 €) non si
  registra nell'app.
- La tessera si crea o rinnova di persona. L'admin crea l'account e stampa la tessera in formato ID-1 (nome, cognome,
  data di nascita, codice; niente QR).
- Apertura tutti i giorni, festivi inclusi, dalle 08:00 alle 23:00; ogni partita finisce entro le 23:00. Fuso orario
  Europe/Rome.
- Dalla fase 2 le partite iniziano ogni 15 minuti. Durata standard: calcio 90 minuti, gli altri campi 60. I buchi tra
  una prenotazione e l'altra sono accettati.
- Il gabbiotto è un PC con mouse e tastiera; i soci usano soprattutto il telefono (Android e iOS, via browser).

## Capabilities and Constraints

- Funzioni e regole sono decise in `docs/superpowers/specs/2026-12-14-allineamento-specifiche-design.md` (prevale
  sulla spec v1) e implementate nella fase 1 sul branch `allineamento-specifiche`. Il design non le cambia.
- La fase 2 di interfaccia riguarda: gli inizi ogni 15 minuti (M1), «Libera il campo» a partita in corso (M5, solo
  admin) e i punti di interfaccia 2 (finestra «Sposta prenotazione» e chiusura delle finestre), 3 (voce «Prenota»:
  campo → data → orari liberi), 5 (navigazione), 6 (agenda del gestionale), 7 (dopo l'accesso il cliente vede subito
  le disponibilità). Dettagli in `docs/superpowers/brainstorming-2026-10-27-migliorie.md`.
- La bacheca pubblica mostra solo «Prenotato», mai chi ha prenotato.
- Le funzioni spente dagli interruttori (registrazione online, reception, contestazioni, chiusure, prezzi e orari
  modificabili, informazioni sulla struttura, tedesco e francese) non compaiono nell'interfaccia.
- Lingue: italiano e inglese. Ogni testo nuovo va in tutte e due.
- Stack esistente: React 19, Vite, React Router 7, TanStack Query, Tailwind CSS 4, i18next.
- Ci vuole una conferma prima di ogni azione che costa o cancella (prenotare, cancellare, incassare, liberare un
  campo). Fanno eccezione le finestre informative.
- Messaggi d'errore in parole semplici, mai codici tecnici.

## Brand Commitments

- Nome: **ASD Palle Girate**.
- **Logo:** emblema con tre palle (calcio in alto, tennis e pallacanestro in basso) legate da un nastro curvo, in
  stile piatto con contorni verde scuro. File fornito il 2026-12-15:
  `C:\Users\MarcoCecchetto\Downloads\Three-ball sports emblem.png` (1349 × 1166, sfondo trasparente). Non è ancora
  nel repository.
- **Palette:** verde scuro `#043725`, crema `#FBF1D6`, verde salvia `#93A670`. Verificato il 2026-12-15 sui pixel del
  logo: sono i suoi tre colori. Restano. Si può aggiungere un colore o ritoccare le sfumature se il risultato migliora
  (deciso dall'utente).
- Stile chiesto dal committente: moderno, sportivo, pulito e intuitivo. Il socio aggiunge: «bello da vedere e facile
  da usare».

## Evidence on Hand

- Specifiche del cliente: `specifiche_corrette.txt`; note Q&A originali: `docs/note-qa-cliente.md`.
- Guide d'uso: `docs/guida-admin.md`.
- Logo: vedi Brand Commitments.
- Nessuna foto dei campi e nessuna testimonianza: non vanno inventate.

## Product Principles

1. **Vedere prima di prenotare.** Capire subito quali campi sono liberi e quando è il compito più frequente, per tutti,
   anche senza accesso.
2. **Nessun errore costoso.** Le regole (doppie prenotazioni, limiti, tessera, 2 ore) si fanno capire prima del
   clic, non dopo con un errore.
3. **Il gabbiotto lavora in fretta.** Con una persona in coda davanti, l'admin deve trovare il cliente, la prenotazione
   e l'azione in pochi clic, senza menu annidati.
4. **Per tutte le età.** Leggibile e facile anche per chi non è pratico, senza diventare lento per chi lo è.

## Accessibility & Inclusion

- Contrasto WCAG 2.2 AA verificato per i colori di stato (test `tokens.test.ts`); lo stato non si affida mai al solo
  colore, c'è sempre un testo.
- Focus visibile, etichette sui campi, `aria-live` per gli esiti, aree di tocco di almeno 44 px.
- Testo di base leggibile (oggi 18 px): da tenere leggibile per tutte le età anche se il layout diventa più compatto.
