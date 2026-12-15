# Guida per l'amministratore

C'è **un solo account amministratore**, condiviso da chi lavora al gabbiotto. L'admin fa tutto il lavoro del gestionale:
clienti, tessere, prenotazioni, pagamenti, rimborsi e le eccezioni. I nomi tra grassetti sono quelli che vedi sullo schermo.

Per entrare: apri il sito, premi **Accedi** e scrivi la **tua email** e la password: si apre **Oggi**.
Al primo accesso devi scegliere una password tua.
Il menu è in alto, nella barra verde: **Oggi**, **Tabellone**, **Clienti**, **Non pagate**, **Rimborsi**.
**Nuovo cliente**, **Prenotazione per un evento** e **Prenota per un cliente** sono pulsanti in cima a **Oggi**.
Le voci delle funzioni in più (**Chiudi campo**, **Richieste**, **Prezzi**, **Orari**, **Account reception**)
compaiono solo se la funzione è accesa: vedi «Interruttori delle funzioni» in [`operations.md`](operations.md).

> **Attenzione: i clienti non ricevono avvisi automatici.** Non partono email né messaggi. Gli avvisi li dai tu,
> a voce o con il pulsante **Avvisa** (vedi più sotto), che scrive un messaggio nell'area del cliente.

> **Attenzione:** le azioni dell'admin (annullare un pagamento, condonare, rimuovere uno strike, cancellare o spostare
> in modo straordinario) restano scritte nel registro delle operazioni, con il motivo.
> Scrivi motivi chiari e senza dati personali di altre persone. Il registro non dice *chi* ha agito: l'account è uno solo.

## Oggi e Tabellone

**Oggi** è la prima schermata: la casella **Cerca**, i pulsanti per creare e prenotare, **Adesso in campo** (chi gioca
ora su ogni campo e fino a quando un campo è libero), **Da incassare prima di giocare** (chi entra in campo nelle prossime
2 ore e non ha pagato), **Non presentati oggi** (partite iniziate e non pagate) e i **Debiti aperti**.

**Tabellone** mostra la giornata intera, come la bacheca dei soci ma con i nomi: ogni partita è una targhetta con lo
stato scritto (**Pagata**, **Da pagare**, **Non presentato**, **Evento**). Un clic su una targhetta apre il **Dettaglio**.
Con **‹ Ieri**, **Domani ›** e il calendario cambi giorno.

Le partite iniziano a **ogni quarto d'ora** (8:00, 8:15, 8:30…) e finiscono entro le 23:00: l'ultimo inizio è alle
21:30 per il calcio e alle 22:00 per gli altri campi. Tra una partita e l'altra possono restare dei buchi.

## Libera il campo

Se un cliente non si presenta, a partita **già iniziata** puoi liberare il campo per chi arriva.

1. In **Oggi**, sulla partita del non presentato, premi **Libera il campo**.
2. La finestra mostra da quando il campo è libero: dal **quarto d'ora successivo** ad adesso.
3. Premi **Libera il campo**, oppure **Libera e prenota per chi subentra** per passare subito alla prenotazione.

La prenotazione liberata **resta da pagare** con il suo prezzo: se il cliente non paga entro la nuova fine riceve uno
strike, come per ogni partita finita. Non si libera prima dell'inizio (vale la cancellazione straordinaria) né a meno di
15 minuti dalla fine.

## Cercare un cliente

1. Premi **Clienti** (o scrivi direttamente nella casella **Cerca** di **Oggi**).
2. Scrivi nome, email o numero tessera. Premi **Invio** o il blocco verde **Cerca**.
3. Premi **Apri la scheda** sul cliente giusto.

Scrivi almeno 2 caratteri.

## Creare un cliente che è al gabbiotto

I clienti nascono **solo qui**: non c'è la registrazione da casa. La quota di 5 € si incassa a mano: l'app non la registra.
Non c'è nessun documento da controllare.

1. Premi **Nuovo cliente**.
2. Compila nome, cognome, data di nascita, email, telefono e lingua preferita.
3. Premi **Crea il cliente**.
4. La tessera è già attiva. Vedi il numero della tessera, la scadenza e una **Password temporanea**.

> **La password temporanea si vede una sola volta.** Consegnala subito al cliente. Al primo accesso lui ne sceglie una sua
> e legge l'informativa sulla privacy (preme **Ho letto**).

**Scadenza:** la tessera vale un anno. Inizia oggi e finisce lo stesso giorno dell'anno dopo, meno un giorno
(attivata il 14/12/2026: valida fino al 13/12/2027 compreso).

## Stampare la tessera

1. Apri la scheda del cliente. Nella parte **Tessera** premi **Stampa tessera**, poi **Stampa**.
2. Stampa su un cartoncino nel formato di una tessera (85,6 × 54 mm) e consegnala.

La tessera stampata **non ha il QR**: porta nome, cognome, data di nascita e codice. Niente email e niente scadenza.

Se la tessera è smarrita premi **Blocca** (motivo «Smarrita»). Con **Sblocca** torna attiva.

## Attivare una tessera «In attesa»

Capita solo per chi si era registrato online prima dell'aggiornamento: ha una tessera «In attesa di attivazione».

1. Apri la sua scheda. Nella parte **Tessera** premi **Attiva**, poi **Sì, attiva**.
2. L'attivazione fissa l'inizio (oggi) e la fine (un anno dopo, meno un giorno).

## Rinnovare la tessera

Nella scheda del cliente, parte **Tessera**: premi **Rinnova**, poi conferma. Dopo aver incassato la quota.

- Tessera **non ancora scaduta**: la fine si sposta di un anno dalla vecchia fine (anche se rinnovi con largo anticipo).
- Tessera **già scaduta**: riparte da oggi, come una tessera nuova.
- Il **codice resta lo stesso**: non si ristampa.
- Si rinnova solo una tessera attiva o scaduta, **non una bloccata** (prima **Sblocca**).

Una tessera scaduta non permette di prenotare: il cliente vede «Tessera scaduta». Non si prenota nemmeno una partita che
inizia dopo la data di fine. Nei 30 giorni prima della scadenza il cliente vede un avviso nella sua area.

## Prenotare per un cliente

1. Apri la scheda del cliente.
2. Controlla che si legga «Può prenotare.». Altrimenti c'è scritto il motivo (tessera non attiva o scaduta, due o più strike).
3. Premi **Prenota per questo cliente**.
4. Scegli il giorno e una fascia libera. Controlla il riepilogo e premi **Sì, prenota**.

## Prenotazioni con etichetta (tornei, scuole, manutenzione)

1. Da **Oggi** premi **Prenotazione per un evento**: scrivi il **nome dell'evento** (per esempio «Torneo» o
   «Manutenzione») e scegli il giorno (**Altro giorno** per le date più avanti).
2. Clicca sulla riga del campo nel tabellone del giorno, poi regola **Inizio** e **Fine** con le frecce: si muovono di un
   quarto d'ora. La durata è libera.
3. Il prezzo lo propone l'app **in proporzione alla tariffa** (tennis 3 h 30 = 63 €). Puoi cambiarlo: se lo cambi, la
   **nota è obbligatoria**.
4. Premi **Crea prenotazione**.

Un evento su più campi si fa con più prenotazioni, una per campo.

Le prenotazioni con etichetta non hanno i limiti del socio. L'etichetta serve anche da promemoria se poi la cedi a un socio.

**Cambiare il prezzo dopo la creazione:** finché la prenotazione **non è pagata**, apri il **Dettaglio** (dal **Tabellone**),
cambia il prezzo e scrivi la **nota** (obbligatoria). Nel dettaglio resta la traccia di ogni cambio: prezzo vecchio e nuovo,
data e ora, nota. Non c'è scritto chi l'ha fatto.

**Prezzo 0 €:** non c'è niente da pagare e la prenotazione non compare mai tra le non pagate.

**Cancellare:** una prenotazione con etichetta si cancella **senza costi in qualsiasi momento prima della fine**, anche a meno di 2 ore:
è dell'ASD. Una con un prezzo, finita e non pagata, compare tra le **Non pagate**.

## Incassare un pagamento

Si incassa sempre **in contanti, l'intero importo**.

- Da **Oggi**: premi **Incassa** sulla riga, poi **Incassato · …**.
- Dalla scheda del cliente: premi **Incassa** vicino alla prenotazione.

Se il cliente ha anche un **debito**, la finestra propone **Solo la partita di oggi** oppure **Partita e debito**:
la seconda incassa la partita e poi salda tutto il debito («Salda tutto»), in un clic.

Se il cliente aveva degli strike, l'incasso li azzera.

### Il cliente ha più debiti: «Salda tutto»

1. Apri la scheda. Sotto **Da pagare** vedi il debito aperto.
2. Premi **Salda tutto**.
3. Controlla l'importo e premi **Sì, salda tutto**. Incassa i contanti.

L'elenco **Non pagate** mostra tutte le prenotazioni ancora da incassare.

### Annullare un pagamento

Se hai incassato per sbaglio:

1. Apri il **Dettaglio** della prenotazione (dal **Tabellone**).
2. Nei movimenti di cassa premi **Annulla pagamento**.
3. Scrivi il motivo e premi **Sì, annulla il pagamento**.

La prenotazione torna da incassare. Gli strike azzerati da quel pagamento tornano.

## Avvisare chi non ha pagato: «Avvisa»

Nell'elenco **Non pagate** e nella scheda del cliente premi **Avvisa**.

- Nell'area del cliente compare **in cima** un messaggio con l'importo da pagare, le prenotazioni interessate e l'avvertenza
  «con 2 strike non potrai più prenotare».
- Il messaggio resta finché il cliente ha un debito e sparisce quando ha saldato.
- Tu vedi «avvisato il …» (l'ultima volta). Se premi di nuovo, la data si aggiorna.
- Non parte nessuna email né messaggio: il cliente lo legge solo entrando nell'app.

## Cancellare una prenotazione per un cliente

Nella scheda, vicino alla prenotazione, premi **Cancella**. La finestra dice se la cancellazione è gratuita o tardiva
(meno di 2 ore prima dell'inizio: l'importo è comunque dovuto).
Se il cliente ha già pagato e la cancellazione è gratuita, la finestra dice quanto restituire in contanti.

## Cancellazione straordinaria

Per quando è l'ASD a dover annullare una partita (guasto, evento, errore). Solo l'admin, **prima dell'inizio** della partita,
anche a meno di 2 ore.

1. Apri la prenotazione (Tabellone o scheda del cliente) e premi **Cancellazione straordinaria**.
2. Scrivi il **motivo** (obbligatorio): il cliente lo legge nella sua area, nella forma «[campo] del [data] alle [ora] cancellata dall'ASD: [motivo]».
3. Conferma.

Il cliente **non paga niente**: nessun debito e nessuno strike. Se aveva già pagato, la prenotazione finisce in **Rimborsi**.

## Spostamento straordinario

Per spostare una partita su un'altra data, ora o campo liberi. Solo l'admin.

1. Apri la prenotazione e premi **Sposta (straordinario)**.
2. La finestra mostra in alto **Adesso** e, appena scegli, **Diventa**. Scegli campo, giorno e orario d'inizio (ogni
   quarto d'ora). La finestra mostra oggi e i 14 giorni seguenti.
3. Scrivi il **motivo** (obbligatorio): il cliente lo legge nella sua area. Premi **Sposta**.

- Ignora le regole del socio: le 2 ore, i 14 giorni e il limite di 3 prenotazioni.
- **Rispetta** i campi già occupati, le altre prenotazioni del cliente che si sovrappongono e la **scadenza della tessera**.
- **Il prezzo resta quello originale**, anche se il campo nuovo costa di più.
- Si può spostare anche una prenotazione già pagata: il pagamento resta valido.
- Il cliente può poi cancellare gratis la prenotazione spostata, anche a meno di 2 ore, purché prima dell'inizio.

## Rimborsi

1. Premi **Rimborsi**. Vedi le prenotazioni pagate e poi annullate (cancellazione straordinaria, chiusura del campo, cancellazione dell'account).
2. Restituisci i contanti al cliente.
3. Premi **Rimborsato**, poi **Sì, rimborsato**. Conferma **solo dopo** aver restituito i soldi.

La voce **Rimborsi** c'è sempre, anche con le funzioni in più spente.

## Condonare un debito

Per cancellare un debito (una multa o una cancellazione tardiva) senza incassarlo:

1. Apri la scheda del cliente.
2. Vicino alla prenotazione premi **Condona**.
3. Scrivi il motivo e premi **Sì, condona**.

Gli strike di quella prenotazione sono azzerati.

## Strike e blocco

- Lo strike arriva quando una partita finisce senza essere stata pagata (anche dopo una cancellazione tardiva).
- Con **2 strike** il cliente non può prenotare. **Nello stesso momento** le sue prenotazioni future **non pagate** si cancellano
  senza costi (quelle già pagate restano). Il cliente lo legge nella sua area. Se poi salda o tu condoni, il blocco cade ma
  le prenotazioni cancellate **non tornano**.
- Per togliere uno strike: nella scheda, sezione **Strike**, **Rimuovi strike**, scrivi la nota e **Sì, rimuovi lo strike**.
  Con meno di due strike il cliente può di nuovo prenotare.

## Password dimenticata di un cliente

1. Apri la scheda del cliente.
2. Premi **Password temporanea**, poi **Sì, crea la password**.
3. Comunica la password al cliente. Si vede **una sola volta**.

La vecchia password smette di funzionare. Il cliente ne sceglie una nuova al primo accesso.

## Clienti che chiedono la cancellazione dell'account

Il cliente la chiede dalla sua area.

- **Senza debiti**: l'account viene anonimizzato subito. Le prenotazioni future si cancellano senza costi
  (quelle già pagate vanno in **Rimborsi**: il cliente è già anonimo, rimborso solo se si presenta).
- **Con un debito aperto**: la richiesta è **rifiutata**. Il cliente legge l'importo da pagare al gabbiotto.
  Quando ha saldato (**Salda tutto**, o **Condona** se decidi di non incassare) potrà chiederla di nuovo.
- Chi aveva già una richiesta in attesa prima dell'aggiornamento: l'account si cancella da solo al saldo,
  e il cliente può ritirare la richiesta.

## Funzioni in più (solo se accese)

Queste parti ci sono solo se l'interruttore corrispondente è acceso in `FEATURES` (vedi [`operations.md`](operations.md)).

### Prezzi (`price_hours`)

1. Premi **Prezzi**. Scrivi il nuovo prezzo in euro, per esempio `12,50`.
2. Premi **Cambia prezzo di** (con il nome del campo), poi **Sì, cambia il prezzo**.

Il prezzo vale per le **nuove** prenotazioni. Quelle già fatte non cambiano.

### Orari di apertura (`price_hours`)

1. Premi **Orari**. Gli orari valgono per tutti i campi, tutti i giorni.
2. Scegli **Apertura** e **Chiusura** (la chiusura deve essere dopo l'apertura). Premi **Salva gli orari**, poi **Sì, salva gli orari**.

Se ci sono prenotazioni future fuori dal nuovo orario, l'app ti avvisa. Restano valide: avvisa tu i clienti.

### Chiudere un campo (`closures`)

1. Premi **Chiudi campo**. Scegli campo, giorno, **Dalle ore**, **Alle ore** e scrivi il **Motivo**.
2. Premi **Controlla e conferma**, poi **Sì, chiudi il campo**. Vedi l'elenco delle prenotazioni annullate.

Se qualcuno aveva già pagato compare «Rimborsi da fare»: premi **Vai ai rimborsi**. **Avvisa tu i clienti.**

### Richieste e contestazioni dei clienti (`disputes`)

1. Premi **Richieste dei clienti** (filtro **Aperte**). Leggi il messaggio e la prenotazione collegata.
2. Per una **Richiesta di aiuto**: aiuta il cliente e premi **Segna come risolta**.
3. Per una **Contestazione**: premi **Accogli** o **Respingi**. Se accogli puoi spuntare **Condona anche il debito o lo strike collegato**.
4. Scrivi la nota di risposta: il cliente la legge. Niente dati personali di altre persone.

### Account della reception (`reception`)

Con `reception` acceso l'admin può creare altri account (**Account reception**). Vale la [guida della reception](guida-reception.md).
Con l'interruttore spento questi account non possono entrare.

## Backup, aggiornamenti, chiavi

Non si fanno dal gestionale. Vedi la [guida operativa](operations.md): backup alla settimana e prima di ogni aggiornamento.
Se perdi l'accesso come admin: reset di emergenza, sempre nella guida operativa.

## Se qualcosa non va

- «Questo orario è già occupato»: scegli un'altra fascia.
- «Tessera scaduta» o «La tessera non è attiva»: rinnova o attiva la tessera prima di prenotare.
- Il cliente ha due o più strike: non può prenotare finché non salda le multe.
