# Ritiro degli eventi speciali, chiusure su più giorni e restyling

> Data: 2026-10-20. Branch: `debug/2026-10-20`.
> Integra la spec `2026-10-13-palle-girate-design.md`: dove le due si contraddicono, prevale questa.
> Le bozze viste dal proprietario sono in `.superpowers/brainstorm/746-1792500573/content/` (non versionate): `stile-generale.html` (scelta C), `griglia.html` (scelta 2), `info-e-accesso.html` (accesso B), `agenda-v2.html`.

## 1. Perché

Il proprietario ha guardato la v1 e ha detto tre cose:

- **L'aspetto sembra «da bambini».** Bordi spessi, colori da semaforo, la griglia dei campi liberi sembra «un foglio Excel». Vuole un'app più seria, con animazioni e colori che stiano bene con la palette senza essere brutti.
- **Gli eventi speciali vanno tolti.** Eventi, scuole e tornei li gestisce la reception fuori dall'app, in modo interno. L'app non deve offrire strumenti per questo e non deve sapere come vengono gestiti.
- **Un campo va chiuso anche per più giorni.** Oggi il modulo permette un solo giorno.

Il lavoro è diviso in due parti, da fare in quest'ordine e con un piano ciascuna:

- **A. Modifiche alle funzioni.** Va prima, così l'agenda nuova non deve più mostrare gli eventi.
- **B. Restyling.**

## 2. Obiettivi, non obiettivi, anti-obiettivi

**Obiettivi**
- Togliere del tutto prenotazioni speciali e serie ricorrenti, dall'interfaccia fino al database.
- Chiudere un campo per un intervallo che attraversa più giorni.
- Dare all'app il tono «app pulita» scelto dal proprietario: bacheca nuova, accesso unificato, agenda a calendario, componenti comuni rinnovati.

**Non obiettivi**
- Nessuna nuova funzione oltre a quelle descritte, per esempio niente elenco o modifica delle chiusure esistenti.
- Nessun ridisegno pagina per pagina dell'area cliente e delle altre pagine del gestionale: prendono il nuovo stile dai componenti comuni.
- Nessuna modalità scura e nessun intervento sulla tessera stampabile.
- Nessun cambiamento alle regole di prenotazione, pagamento o strike.

**Anti-obiettivi** (il lavoro è fallito anche se tecnicamente funziona)
- La bacheca sembra ancora una tabella o un foglio di calcolo.
- Lo stato di una fascia o di una prenotazione si capisce solo dal colore.
- Le animazioni rallentano il lavoro al banco o danno fastidio. Con «riduci movimento» attivo devono sparire.
- Cade una delle priorità assolute: niente doppie prenotazioni, limiti rispettati, prezzo originario conservato, nessuna prenotazione con tessera bloccata o non attivata.

## 3. Vincoli

- Restano lo stack attuale (React 19, Tailwind 4, Vite; Fastify e Kysely) e le versioni esatte nel `package.json`.
- Restano il testo base a 18 px, i controlli toccabili di almeno 44 px (`min-h-11`) e il contrasto WCAG 2.2 AA, verificato da `tokens.test.ts`.
- Restano le lingue IT, EN, DE e FR per la parte pubblica: ogni testo nuovo va in tutti e quattro i file `public.json`. Il gestionale resta solo in italiano (`staff.json`), come oggi.
- `npm run verify` e `npm run smoke` devono restare verdi alla fine di ciascuna parte.
- Solo git locale e push solo su richiesta. Il remote `origin` (GitHub) esiste dal 2026-10-20.

---

## Parte A — Modifiche alle funzioni

### A1. Ritiro delle prenotazioni speciali e delle serie ricorrenti

**Regola nuova.** Ogni prenotazione è «standard»: ha sempre un cliente e segue le regole del §2.3 della spec, cioè limite 3/14, orizzonte di 14 giorni e niente sovrapposizioni. La reception prenota per conto di un cliente solo con la prenotazione standard, dalla scheda cliente, come già oggi. Gli eventi stanno fuori dall'app.

**Cosa sparisce**
- **Frontend:**
  - la pagina `SpecialEventPage` e la rotta `/gestionale/evento-speciale`;
  - la voce «Evento speciale» del menu in `StaffLayout`;
  - i testi in `staff.json` usati solo da lì;
  - le etichette e i campi di tipo, etichetta e serie nell'agenda (`AgendaPage`, `whoOf`), nel dettaglio (`BookingDetailDialog`, riga «Tipo») e nei tipi (`staffTypes.ts`, `types.ts`).
- **API:**
  - `POST /api/staff/bookings/special`, `POST /api/staff/series/preview`, `POST /api/staff/series`;
  - gli schemi `specialBookingRequestSchema` e `seriesRequestSchema` in `packages/shared`;
  - i campi `kind`, `label` e `seriesId` nelle risposte (`http/dto.ts` e simili).
- **Dominio:**
  - `modules/bookings/special.ts` e `series.ts`, con i loro test;
  - l'avviso allo staff per gli speciali non pagati (`alertUnpaidSpecials` in `end-of-slot.ts`, il template `staff.special_unpaid` in `outbox.ts` e il campo `unpaidSpecialAlerts` del risultato del job);
  - ogni ramo `kind === 'special'` nei moduli e nei test (pagamenti, strike, query, concorrenza, fixture).
- **Database:** una nuova migrazione `0007_retire_special_bookings.sql`. Le migrazioni già applicate non si toccano. La 0007:
  - si ferma con un errore chiaro se esistono righe in `booking_series` o prenotazioni con `kind = 'special'`. Non cancella né converte dati in silenzio;
  - elimina `bookings.series_id`, `bookings.label` e `bookings.kind` e la tabella `booking_series`, con i relativi permessi;
  - ricostruisce i vincoli che citavano `kind`. Eliminando la colonna, PostgreSQL elimina in silenzio anche i vincoli che la usano, quindi vanno ricreati esplicitamente nella stessa migrazione:
    - il CHECK `bookings_owner` («una standard ha sempre `customer_id`») diventa `customer_id NOT NULL`;
    - il vincolo di esclusione `bookings_customer_no_overlap` (sovrapposizioni per cliente) va ricreato con `WHERE (state = 'active')` e **con lo stesso nome**, perché `modules/bookings/constraints.ts` traduce l'errore del database in `CUSTOMER_OVERLAP` in base al nome;
  - il vincolo di esclusione contro le doppie prenotazioni sullo stesso campo resta invariato. Va verificato che sopravviva alla migrazione.
  - Un test di schema verifica che, dopo la 0007, esistano tutti e tre i vincoli: doppia prenotazione, sovrapposizione per cliente e cliente obbligatorio.
- **Documenti:**
  - nella spec 2026-10-13, D9, D10, A6 e il paragrafo «Prenotazione speciale» (§2.3) vengono marcati come ritirati il 2026-10-20, con rimando a questo documento. Vanno aggiornati anche la tabella dei permessi (§3) e lo schema dei dati (§5);
  - `docs/guida-reception.md`: si tolgono menu ed esempio dell'evento speciale. **Non** si aggiunge un'istruzione sostitutiva: il proprietario ha detto esplicitamente che il modo di tenere libero un campo per un evento lo decide il personale internamente, e l'app non deve suggerirlo;
  - `docs/checklist-rilascio.md`: si toglie la domanda sugli speciali con etichetta;
  - `docs/superpowers/backlog.md`: si chiudono i punti sugli speciali.

**Database di sviluppo.** Se la 0007 si ferma perché esistono dati speciali, il README spiega come ripartire da un database di sviluppo vuoto. In produzione non ci sono dati: l'app non è mai stata installata.

**Test**
- I test degli speciali e delle serie vengono cancellati, non adattati.
- Un test di schema verifica che, dopo la 0007, una prenotazione senza cliente venga rifiutata dal database.
- I test di concorrenza sulle doppie prenotazioni devono passare invariati.
- Le chiamate alle tre rotte rimosse ricevono 404.

### A2. Chiusura di un campo su più giorni

Il server accetta già un intervallo qualsiasi (`closureRequestSchema`: `startsAt`, `endsAt`) e il §6.4 della spec non va cambiato. Cambia solo la pagina `ClosurePage`.

**Modulo**
- Campo, **dal giorno**, **al giorno** (all'inizio uguale al primo) e motivo.
- La casella **«Giornate intere»** è attiva di default:
  - attiva, la chiusura va dall'apertura del primo giorno alla chiusura dell'ultimo, secondo gli orari pubblici attuali;
  - disattivata, compaiono «dalle» (riferito al primo giorno) e «alle» (riferito all'ultimo).
- **Controlli:** il giorno finale non può precedere quello iniziale e la fine deve essere dopo l'inizio. Il messaggio d'errore sta sul campo sbagliato.
- **Conferma:** la finestra riassume campo, dal giorno e ora, al giorno e ora, numero di giorni e motivo, insieme all'avviso già esistente sulle prenotazioni che verranno annullate. L'esito resta quello di oggi: numero di annullate, rimborsi e `ClosureFollowUp`.
- **Ora legale:** i giorni e gli orari sono locali (Europe/Rome) e si convertono con `localDateTime`, quindi un intervallo che attraversa il cambio dell'ora resta corretto. Serve un test con una chiusura a cavallo dell'ultima domenica di ottobre.

**Test:** chiusura su un giorno solo, su più giorni con «Giornate intere», su più giorni con gli orari, giorno finale prima dell'iniziale, e il cambio dell'ora legale.

---

## Parte B — Restyling

### B1. Fondamenta visive

**Tono.** «App pulita», la bozza C. Sfondo crema chiaro, schede quasi bianche con ombre morbide, verde scuro per testi e azioni, salvia solo come tinta tenue. Niente bordi spessi.

**Token** (in `index.css`, `@theme`)
- Restano `brand #043725`, `cream #FBF1D6` e `sage #93A670`.
- Si aggiungono `surface #FFFDF7` (schede) e `canvas #F8F3E6` (sfondo pagina, una variante più chiara del crema), più una tinta di linea (verde brand al 8–12 % circa). I valori esatti delle tinte li sceglie chi realizza, purché passino i test di contrasto.
- I token di stato (`free`, `busy`, `closed`, `past`, `unpaid`) restano. Si usano come etichette tenui, non come celle piene.
- `tokens.test.ts` viene esteso: il brand su `surface` e su `canvas` deve dare almeno 4,5:1.

**Carattere.** Inter, incluso nell'app con il pacchetto `@fontsource-variable/inter` (versione esatta). Non si carica da Google Fonts, così i dati dei visitatori non vanno a terzi (privacy UE).

**Forme e ombre.** Angoli di 12–16 px per le schede e di 10–12 px per pulsanti e campi. Ombre leggere, per esempio `0 2px 10px` con il verde brand al 7 % circa.

**Animazioni** (solo CSS, nessuna libreria nuova)
- 150–250 ms, uscita morbida.
- Le schede e le liste compaiono con una dissolvenza e un leggero spostamento verso l'alto.
- I pulsanti e gli orari reagiscono al tocco con una piccola riduzione di scala.
- Il cambio di giorno o di sport scorre in modo morbido.
- I dialoghi entrano con dissolvenza e scala.
- Con `prefers-reduced-motion: reduce` tutte le animazioni si spengono.

### B2. Intestazione e componenti comuni

- **Intestazione:** marchio a sinistra (un piccolo simbolo più «Palle Girate»), navigazione e lingua. Da ospite c'è **un solo** pulsante «Accedi», pieno e arrotondato, al posto di «Accedi» più «Registrati».
- **Componenti:** `Button`, `fields`, `Alert`, `Modal`, `ConfirmDialog`, `ReasonConfirmDialog`, `Loading`, `DayPicker`, `LanguageSelect` e il menu di `StaffLayout` adottano forme, ombre e animazioni nuove. Restano invariate le API dei componenti e l'accessibilità: etichette, `aria-*`, focus visibile e 44 px.
- **Le altre pagine** (area cliente, cambio password, assistenza, pagine del gestionale diverse dall'agenda) non vengono ridisegnate. Basta che ereditino lo stile e che non restino stili vecchi evidenti, per esempio `border-2 border-brand` su contenitori.

### B3. Bacheca dei campi liberi

**Telefono (sotto il breakpoint `md`)**
1. **Giorni:** una barra scorrevole con «Oggi» più i giorni successivi, come oggi ma nello stile a segmenti.
2. **Sport:** quattro pulsanti, Calcio, Tennis, Canestro e Bocce, in quest'ordine. Compaiono solo gli sport con almeno un campo attivo. Il primo è selezionato di default e la scelta sta nell'indirizzo (`sport=`).
3. **Lista degli orari dello sport:** una riga per ogni inizio di fascia del giorno. Ogni riga ha l'orario e uno stato scritto:
   - con un campo solo: «Libero», «Prenotato» o «Chiuso»;
   - con più campi dello stesso sport: «N campi liberi» o «1 campo libero», oppure «Prenotato» o «Chiuso» se nessun campo è libero. «Chiuso» vale se tutti i campi sono chiusi, altrimenti «Prenotato».
   - Le righe libere sono piene e toccabili; le altre sono sbiadite e non toccabili.
   - Nel giorno di oggi le fasce già iniziate non si mostrano.
4. **Intestazione dello sport:** prezzo e durata, per esempio «18 € · 60 min». Se i campi dello stesso sport hanno prezzi diversi: «da X €».

**Tablet e PC (`md` e oltre).** Niente pulsanti degli sport. Gli sport stanno in colonne affiancate, ognuna con la sua intestazione e la sua lista di orari. Questo mantiene il requisito «vista con tutti i campi affiancati» (spec, §2.2). Se le colonne non ci stanno, la pagina scorre in orizzontale come oggi.

**Toccare un orario libero**
- **Ospite:** va all'accesso e poi torna alla conferma, come oggi.
- **Personale:** vede la bacheca ma non prenota, come oggi.
- **Cliente:** si apre `BookingDialog` con il campo scelto dall'app. È il primo campo libero di quello sport a quell'ora, in ordine di nome. La conferma lo dice chiaramente, per esempio «Tennis 1 · 10:00–11:00 · 18 €».
  - Se all'invio quel campo risulta occupato (errore di fascia non più libera), il dialogo prova da solo il successivo campo libero dello stesso sport alla stessa ora, **ma solo se ha lo stesso prezzo**.
  - Se l'altro campo libero costa diverso, il dialogo non prenota. Mostra il nuovo campo e il nuovo prezzo e chiede di confermare di nuovo: il cliente non deve mai pagare un prezzo che non ha visto.
  - Se non ci sono altri campi liberi, mostra l'errore di oggi.
  - Il prezzo memorizzato resta quello del campo effettivamente prenotato.
- **Indirizzo:** restano `day`, `court` e `start` per il dialogo, a cui si aggiunge `sport`. Dopo l'accesso si torna alla conferma giusta.

**«Prezzi e informazioni»** (bozza `info-e-accesso.html`)
- Una scheda per sport con nome, numero di campi, durata e prezzo («da X €» se i prezzi differiscono).
- Sotto, un elenco breve con dati che l'app ha già: orari di apertura, «prenoti fino a N giorni prima», «cancellazione gratuita fino a N ore prima» (da `cancellationWindowMinutes`) e «si paga in contanti alla reception, prima di giocare».
- Il testo della struttura scritto dall'admin compare solo se esiste. La frase segnaposto «saranno presto disponibili» sparisce.

**Animazioni.** Le righe compaiono in sequenza molto rapida (pochi ms ciascuna, con un tetto totale) quando cambiano giorno o sport. La riga toccata reagisce subito.

### B4. Accesso e registrazione in una pagina sola

Bozza B.
- **`/accedi`:** una scheda con il titolo («Bentornato» o simile, tradotto), il modulo di accesso e, sotto, «Prima volta da noi?» con il pulsante secondario «Crea un account».
- **«Crea un account»** porta a `/registrati`. La rotta resta, ma mostra la **stessa pagina** con il modulo di registrazione aperto al posto di quello di accesso, con una transizione e un link «Hai già un account? Accedi».
- I campi, le regole e il messaggio finale con il numero tessera restano quelli di oggi.
- I link esistenti e la guardia `GuestOnly` continuano a funzionare.

### B5. Agenda della reception

Bozza `agenda-v2.html`.
- **Testata:**
  - titolo con il giorno;
  - «‹ Ieri», «Oggi», «Domani ›» e un selettore della data, che sostituisce l'attuale campo data con i tre pulsanti;
  - tre numeri del giorno:
    - **prenotazioni:** quelle attive;
    - **da incassare:** la somma di quelle con `isPayable`;
    - **non pagate:** quelle in `unpaid_strike`.
  - I tre numeri sono un'aggiunta mia, che il proprietario ha visto senza obiettare.
- **Calendario:**
  - una colonna per campo e l'asse delle ore a sinistra, dall'apertura alla chiusura del giorno;
  - ogni prenotazione è un blocco posizionato e alto in proporzione a inizio e durata, con chi ha prenotato (link alla scheda cliente), orario, prezzo ed etichetta di stato (`BookingBadges` nel nuovo stile);
  - **nessuna striscia colorata laterale:** il proprietario l'ha chiesto esplicitamente;
  - gli spazi senza prenotazioni restano vuoti e spariscono le celle «Occupato fino alle…».
- **Cancellazioni tardive:** l'agenda le riceve ancora (`listAgenda` restituisce `active` e `late_cancelled`), ma liberano il campo, quindi nella stessa fascia può esserci un'altra prenotazione. Non vanno nel calendario: compaiono in un elenco compatto «Cancellazioni tardive da incassare» sotto il calendario, con chi, campo, orario, prezzo, stato e le stesse azioni. Il loro importo, se pagabile, conta in «da incassare». Il conteggio «prenotazioni» riguarda solo quelle attive.
- **Azioni:** «Incassa» e «Dettagli» compaiono passando sopra il blocco, quando ha il focus della tastiera (`focus-within`) o dopo un tocco sul blocco. Devono restare raggiungibili con la tastiera e annunciate dagli screen reader con le etichette di oggi.
- **Linea dell'ora attuale:** solo quando si guarda il giorno di oggi, aggiornata ogni minuto.
- **Schermi stretti:** scorrimento orizzontale con la colonna delle ore fissa.
- **Restano** i dialoghi `PayDialog`, `BookingDetailDialog` e gli avvisi.

---

## 4. Cosa resta a chi realizza

- I valori esatti delle tinte, delle ombre e delle durate, entro i limiti indicati e con i test di contrasto verdi.
- I breakpoint precisi, purché `md` resti il passaggio tra la lista per sport e le colonne affiancate.
- Il simbolo del marchio nell'intestazione: semplice e geometrico, senza immagini esterne.
- Il modo di misurare l'altezza dei blocchi dell'agenda, purché le durate di 60 e 90 minuti siano proporzionate.
- I nomi dei nuovi testi i18n e i file dei test.

## 5. Scelte fatte da me (da controllare)

1. La migrazione 0007 elimina colonne e tabella e si ferma se trova dati speciali, invece di lasciarli nel database inutilizzati.
2. Chiusura su più giorni con la casella «Giornate intere» attiva di default.
3. Inter incluso nell'app, non caricato da Google.
4. Nel giorno di oggi le fasce già iniziate non compaiono in bacheca.
5. Prezzi diversi nello stesso sport mostrati come «da X €».
6. Nuovo tentativo automatico sull'altro campo dello stesso sport se quello scelto viene preso nel frattempo, solo a parità di prezzo. Altrimenti si chiede una nuova conferma.
10. Le cancellazioni tardive escono dal calendario dell'agenda e vanno in un elenco a parte sotto il calendario.
7. «Crea un account» porta a `/registrati`, che mostra la stessa pagina con la registrazione aperta.
8. I tre numeri in testa all'agenda.
9. Animazioni solo in CSS, con lo spegnimento per «riduci movimento».
