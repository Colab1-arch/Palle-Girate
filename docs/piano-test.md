# Piano di test (bozza)

Prove a mano dell'app prima di mostrarla al cliente. Siamo in tre: ognuno segue la sua parte (A, B o C), poi tutti
provano la parte «Per tutti». Spunta le caselle mentre provi e segnala ogni problema (vedi in fondo).

Non serve essere sviluppatori: basta seguire i passi e scrivere bene cosa è successo.

## Prima di iniziare

### Avviare l'app sul proprio computer

Servono Docker Desktop acceso e Git.

1. Scarica il progetto: `git clone https://github.com/Colab1-arch/Palle-Girate.git`
2. Nella cartella, copia `.env.example` in `.env` e sostituisci **tutti** i valori seguendo i commenti del file.
3. Avvia: `docker compose up -d --build`
4. Crea l'admin: `docker compose exec backend npm run admin:create` (chiede l'email; la password la scegli al primo accesso).
5. Apri http://localhost:8080.

### Cosa serve sapere

- **Due ruoli.** L'**admin** è chi sta al gabbiotto: lavora dal PC, nel «gestionale». Il **cliente** usa il telefono:
  vede il tabellone, prenota, guarda la sua area. Per provare tutti e due insieme usa due browser diversi (o una finestra
  in incognito), oppure PC per l'admin e telefono per il cliente.
- **I clienti li crea l'admin.** Non ci si registra da soli: l'admin crea il cliente al gabbiotto e gli dà una password
  temporanea. Usa email inventate, per esempio `mario.prova@example.com`.
- **Le regole:** si prenota fino a 14 giorni avanti, al massimo 3 prenotazioni attive per cliente. Cancellare è gratis
  fino a 2 ore prima dell'inizio; dopo, l'importo resta da pagare. Si paga in contanti al gabbiotto, all'arrivo o al
  più tardi a fine partita. Una partita finita senza pagamento dà uno **strike**; con **2 strike** il cliente è bloccato.
- **Gli strike arrivano dopo la fine della partita**, al massimo un minuto dopo. Per provarli prenota una partita che
  finisce presto, oppure usa il campo con la durata più breve.
- **La guida dell'admin** spiega ogni pulsante: `docs/guida-admin.md`.

### Cosa NON provare

- Le **funzioni extra** (registrazione, chiusura dei campi, richieste dei clienti, serie, prezzi e orari, lingue
  tedesca e francese…): sono spente, è voluto.
- Il **telefono** funziona ma non è ancora rifinito: segnala i problemi gravi (una cosa che non si riesce a fare, un
  testo tagliato), non quelli di gusto.

## Parte A: il gabbiotto (admin, dal PC)

- [ ] **Primo accesso dell'admin:** entra con l'email, scegli una nuova password.
- [ ] **Nuovo cliente:** «+ Nuovo cliente», compila i dati. Controlla che compaiano il numero di tessera e la password
      temporanea, e che **Stampa tessera** apra la tessera da stampare.
- [ ] **Cercare un cliente:** per nome, per email e scrivendo il numero di tessera (deve aprire subito la scheda).
- [ ] **Prenotare per un cliente:** dalla scheda, «Prenota per questo cliente». Scegli campo, giorno e orario.
- [ ] **Prenotazione con etichetta** (torneo, scuola, manutenzione): da «Prenotazione per un evento», con una durata a
      piacere. Controlla il prezzo proposto.
- [ ] **Incassare** in tre modi: da «Oggi» (riquadro «Da incassare prima di giocare»), dalla scheda del cliente e
      cliccando una prenotazione nel **Tabellone** (pulsante «Incassa · importo»).
- [ ] **Annullare un pagamento:** nel dettaglio di una prenotazione pagata, «Annulla pagamento», con il motivo.
- [ ] **Cancellazioni dalla scheda del cliente**, in tutti e quattro i casi. Prima di confermare, leggi cosa dice la
      finestra:
  - [ ] più di 2 ore prima, non pagata → «Gratuita»;
  - [ ] più di 2 ore prima, già pagata → «Restituisci … in contanti»;
  - [ ] meno di 2 ore prima, non pagata → «Deve comunque …» e lo strike se non paga;
  - [ ] meno di 2 ore prima, già pagata → «Nessun rimborso».
- [ ] **Cancellazione straordinaria** (dal dettaglio nel Tabellone), con il motivo. Se era pagata, deve comparire in
      **Rimborsi**; lì premi «Rimborsato».
- [ ] **Spostamento straordinario** (dal dettaglio nel Tabellone) su un altro campo o orario, con il motivo.
- [ ] **Libera il campo:** su una partita in corso non pagata, da «Oggi». Prova anche «Libera e prenota per chi
      subentra»: dopo aver cercato il cliente, la prenotazione deve aprirsi già su quel campo e su quell'orario.
- [ ] **Tessera:** Rinnova, Blocca, Sblocca. Con la tessera bloccata il cliente non deve poter prenotare.
- [ ] **Password temporanea** per un cliente che l'ha dimenticata: la vecchia password non deve più funzionare.

## Parte B: il cliente (dal telefono)

- [ ] **Tabellone da non registrati:** si vedono i campi liberi e occupati, **senza nomi** di chi gioca.
- [ ] **Primo accesso:** con la password temporanea data dall'admin. Deve chiedere una password nuova, poi l'informativa
      privacy.
- [ ] **Prenotare** dal tabellone e da «Prenota»: orari ogni quarto d'ora, il riepilogo prima della conferma.
- [ ] **I limiti:** la quarta prenotazione attiva deve essere rifiutata; anche una oltre i 14 giorni.
- [ ] **La mia area:** prenotazioni, stato del pagamento, strike, eventuale importo da pagare.
- [ ] **Spostare** una propria prenotazione.
- [ ] **Cancellare** una propria prenotazione, sia gratuita (più di 2 ore prima) sia tardiva (meno di 2 ore prima): la
      finestra deve dire prima se si paga.
- [ ] **Lingua:** passa all'inglese e controlla che tutto sia in inglese, importi compresi («€18.00»).
- [ ] **Profilo:** cambia i dati e la password.
- [ ] **Cancellare l'account:** con un debito deve essere rifiutata (con l'importo); senza debiti l'account sparisce e
      non si può più entrare.

## Parte C: strike, debiti e blocco (admin e cliente insieme)

- [ ] **Partita non pagata:** lascia finire una partita senza incassare. Entro un minuto: strike nella scheda del
      cliente, la prenotazione in «Non pagate», il debito nell'area del cliente.
- [ ] **Avvisa:** dalla scheda, «Avvisa». Il cliente deve vedere il messaggio in cima alla sua area.
- [ ] **Salda tutto:** la finestra deve elencare le prenotazioni da pagare e dire che lo strike si toglie. Dopo il
      saldo: debito a zero, strike tolto.
- [ ] **Secondo strike:** con 2 strike il cliente è bloccato e le sue prenotazioni future **non pagate** si cancellano
      da sole. Quelle pagate restano.
- [ ] **Uscire dal blocco** in tre modi: «Salda tutto», «Condona» su un debito, «Rimuovi strike».
- [ ] **Cancellazione tardiva non pagata:** a fine partita deve arrivare lo strike, come per una partita non giocata.

## Per tutti

- [ ] Prova a fare le cose «sbagliate»: doppio clic sui pulsanti, tasto Indietro del browser, due finestre aperte sulla
      stessa prenotazione, campi lasciati vuoti.
- [ ] Leggi i testi: sono chiari? C'è qualcosa che non capiresti se fossi un socio del circolo o chi sta al gabbiotto?
- [ ] Al gabbiotto si dice «gabbiotto», non «reception»: segnala se trovi «reception» nei testi.

## Come segnalare un problema

Apri una **Issue** su GitHub (scheda «Issues» del repository, «New issue»), una per problema, con:

1. **Cosa stavi facendo**, passo per passo (per esempio: «scheda di Mario Prova → Cancella sulla prenotazione di domani
   alle 18:00»).
2. **Cosa ti aspettavi.**
3. **Cosa è successo**, con il testo esatto di eventuali messaggi.
4. **Uno screenshot**, se si vede qualcosa.
5. **Dove:** PC o telefono, e quale browser.

Se non sei sicuro che sia un errore, aprila lo stesso e scrivi «dubbio» nel titolo.
