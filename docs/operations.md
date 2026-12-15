# Guida operativa

Per chi installa e gestisce il server. Frasi brevi, comandi da copiare.

I comandi vanno lanciati dalla **cartella del progetto**. Sul server è una shell Linux; su Windows è Git Bash.

> **ATTENZIONE: non usare mai `docker compose down -v`.**
> Il flag `-v` cancella il volume del database: si perdono **tutti i dati** (prenotazioni, pagamenti, strike, clienti).
> Per fermare l'app si usa `docker compose down`, senza `-v`.

## Primo avvio

1. Copia il modello e apri il file `.env`:

   ```bash
   cp .env.example .env
   ```

2. Sostituisci **tutti** i valori di esempio. Il file `.env` non va mai committato né condiviso.
   - `POSTGRES_OWNER_PASSWORD` e `APP_DB_PASSWORD`: due password lunghe e diverse. Usa solo lettere e numeri.
     Genera una password: `node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"`
   - `ENCRYPTION_KEYS`: una chiave di 32 byte nel formato `1:<chiave>`. Genera la chiave:
     `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`
   - Le righe `DATABASE_URL_OWNER` e `DATABASE_URL` servono solo allo sviluppo fuori da Docker: in Docker le costruisce Compose.
3. Avvia tutto. Il primo avvio costruisce le immagini, applica le migrazioni e inserisce campi e prezzi iniziali:

   ```bash
   docker compose up -d --build
   docker compose ps
   ```

   Aspetta che `db`, `backend` e `frontend` siano `healthy`. L'app è su http://localhost:8080.
   Nel browser scrivi **esattamente** l'indirizzo di `APP_ORIGIN` (qui `http://localhost:8080`, non `http://127.0.0.1:8080`):
   con un indirizzo diverso l'accesso non riesce. Vale anche in LAN e con il dominio.
4. Crea l'amministratore. Il comando chiede l'**email** (è il suo accesso) e **mostra una password temporanea**: annotala, si vede una sola volta.
   Al primo accesso l'admin deve scegliere una password sua.

   ```bash
   docker compose exec backend npm run admin:create
   ```

   Se esiste già un amministratore il comando si ferma con «Esiste già un amministratore». È normale.

## Aggiornamento

1. **Prima il backup** (vedi più sotto).
2. Poi:

   ```bash
   git pull
   docker compose up -d --build
   ```

3. Le migrazioni partono da sole. Controlla con `docker compose ps` che tutto sia `healthy`.

### Passaggio all'accesso con email (una volta sola)

Fino a questa versione l'admin entrava con un nome utente. Ora tutti entrano con l'**email**. Dopo il primo aggiornamento a questa versione,
assegna l'email all'admin che esiste già (il comando la chiede e non tocca la password):

```bash
docker compose exec backend npm run admin:set-email
```

Da fuori Docker (sviluppo): `npm run admin:set-email -w @palle/backend`.
Va lanciato **una volta**. Se l'email è già di un altro account, il comando si ferma senza cambiare niente.
Finché non lo fai l'admin non può entrare con l'email. Gli account reception già esistenti restano nel database
ma, con l'interruttore `reception` spento, non possono entrare.

### Fase 2: inizi ogni 15 minuti e «Libera il campo»

La migrazione `0013_court_release.sql` aggiunge solo la colonna `bookings.original_ends_at` (vuota per le prenotazioni
esistenti) e un controllo che permette di accorciare una prenotazione una volta sola, con «Libera il campo». Non cambia
nessun dato. Le prenotazioni esistenti sono già sui quarti d'ora, quindi non serve nessun passaggio a mano.
La `0014_court_release_insert_guard.sql` aggiunge un controllo: una prenotazione nuova nasce sempre senza
`original_ends_at`. Anche questa non cambia nessun dato.

## Interruttori delle funzioni

Le funzioni che non erano nelle richieste del cliente sono **spente**. Si accendono nella variabile `FEATURES` del `.env`,
con i nomi separati da virgole (esempio: `FEATURES=closures,disputes`).

- **Vuota = tutte spente.** È il valore da usare in produzione, salvo funzioni concordate col cliente.
- Dopo ogni modifica **riavvia il backend**: `docker compose up -d` (se hai cambiato solo `FEATURES`, Compose lo ricrea da solo).
- Un nome sbagliato **blocca l'avvio** del backend e il messaggio elenca i nomi ammessi.
- Spenta, una funzione sparisce dai menu **e** il server rifiuta le sue richieste (come se non esistessero, errore 404).
- I dati creati quando la funzione era accesa (prenotazioni, chiusure, serie) restano validi; da spenta non se ne creano di nuovi.
- «Rimborsi da effettuare» resta sempre acceso.

| Nome | Funzione | Effetto quando è accesa |
|---|---|---|
| `registration` | Registrazione online | Pagina `/registrati` e link «Registrati»; i clienti si creano anche da casa |
| `reception` | Account reception | L'admin crea altri account di staff (`/gestionale/account`); gli account esistenti possono entrare |
| `disputes` | Contestazioni e assistenza | Il cliente scrive dall'area; lo staff risponde da «Richieste dei clienti» |
| `closures` | Chiusura dei campi | Voce «Chiudi campo»; le prenotazioni coinvolte si annullano (i rimborsi restano sempre accesi) |
| `manual_strikes` | Strike manuali | Lo staff assegna uno strike a mano (solo API, nessuna schermata) |
| `card_replacement` | Sostituzione della tessera | Nuova tessera al posto di una smarrita (solo API) |
| `series` | Serie ricorrenti | Prenotazioni che si ripetono ogni settimana (solo API) |
| `customer_special` | Prenotazione speciale intestata a un cliente | In «Evento speciale» compare la scelta «Cliente» |
| `price_hours` | Prezzi e orari modificabili | Voci «Prezzi» e «Orari» per l'admin |
| `facility_info` | Informazioni sulla struttura | Testo della struttura nel riquadro «Prezzi e informazioni» della bacheca (prezzi, orari e anticipo ci sono sempre) |
| `extra_languages` | Tedesco e francese | Si può scegliere DE e FR; spenta, chi li ha nel profilo o nel browser vede l'inglese |

Dettagli e motivi di ogni funzione: [`proposte-per-cliente.md`](proposte-per-cliente.md).

## Arresto e riavvio

```bash
docker compose down        # ferma l'app, i dati restano
docker compose up -d       # la riavvia
```

> **Mai `docker compose down -v`.** Cancella i dati.

## Backup e ripristino

Non c'è nessun backup automatico: è una scelta voluta. Il backup si fa **a mano**.

### Rischi

Se il disco si guasta, se qualcuno lancia `down -v` per sbaglio, se arriva un ransomware o in caso di errore umano,
**si perde tutto quello che è successo dopo l'ultimo backup**: prenotazioni, pagamenti, strike.

### Raccomandazioni

- Un backup **alla settimana** e **prima di ogni aggiornamento**.
- Una **copia fuori dal server** (altro computer, disco esterno, cloud privato).
- Una **prova di ripristino** ogni tanto, su un database di prova, per sapere che funziona (procedura sotto).

> **Conserva la chiave di cifratura insieme ai backup.**
> Senza `ENCRYPTION_KEYS` del `.env` i telefoni dei clienti nel backup sono illeggibili.
> Non lasciare la chiave in chiaro accanto al backup su un disco che altri possono leggere: tienila in un posto sicuro a parte.

### Fare un backup

```bash
bash scripts/backup.sh
```

Crea `backups/palle_girate_<AAAAMMGG-OOMMSS>.dump`. La cartella `backups/` non va in git.
Due backup nello stesso secondo si sovrascrivono: aspetta un secondo tra uno e l'altro.
Con `COMPOSE_FILE` (variabile d'ambiente di Compose, su Linux i file si separano con `:`) si scelgono altri file Compose.

### Ripristinare un backup

> **ATTENZIONE: il ripristino sovrascrive i dati attuali.** Prima fai un backup dello stato attuale.

Da eseguire sul server:

```bash
bash scripts/restore.sh backups/palle_girate_<data>.dump
```

Lo script:

1. chiede di scrivere esattamente `RIPRISTINA` (altro testo = nessuna modifica);
2. ferma il backend;
3. ripristina il backup in un database **nuovo** (`palle_girate_ripristino`), in **una sola transazione**:
   se qualcosa va storto, il database nuovo si elimina e quello attuale resta com'era;
4. scambia i nomi: il database attuale diventa `palle_girate_prima_<AAAAMMGG-OOMMSS>`, quello nuovo diventa `palle_girate`.
   Prima chiude le connessioni rimaste aperte al database (per esempio un `psql` dimenticato): il backend è già fermo;
5. applica le migrazioni (utile se il backup è di una versione più vecchia);
6. riavvia il backend, anche in caso di errore.

Alla fine lo script dice come si chiama il database precedente e stampa il comando per eliminarlo, per esempio:

```bash
docker compose exec db sh -c 'dropdb -U "$POSTGRES_USER" palle_girate_prima_20261020-103000'
```

Eliminalo **solo dopo** aver controllato che l'app funziona (accesso, prenotazioni, pagamenti). Finché c'è occupa spazio
e contiene i dati di prima, compresi quelli personali: non dimenticarlo.
Se le migrazioni falliscono, lo script lo dice: il backup è già ripristinato ma l'app potrebbe non funzionare.
Correggi la causa e rilancia `docker compose run --rm --no-deps migrate`; il database precedente resta conservato.

Il ciclo dump e ripristino è provato da un test automatico su un database di prova.

### Prova di ripristino (su un database di prova)

Serve a sapere che il backup funziona, **senza toccare i dati veri**.

> **Lo script ferma il backend per tutta la durata della prova e poi lo riavvia.** Durante la prova l'app non risponde.
> Falla quando il centro è chiuso.

Da eseguire sul server, dalla cartella del progetto. Il nome `prova_ripristino` è solo un esempio: **non usare mai il nome del database vero**.

```bash
# 1. Crea il database di prova (il nome utente è letto dal container, nessuna password da scrivere)
docker compose exec db sh -c 'createdb -U "$POSTGRES_USER" prova_ripristino'

# 2. Ripristina il backup nel database di prova (scrivi RIPRISTINA quando richiesto)
RESTORE_DB=prova_ripristino RESTORE_SKIP_MIGRATE=1 bash scripts/restore.sh backups/palle_girate_<data>.dump

# 3. Controlla che i dati ci siano (per esempio il numero di campi)
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d prova_ripristino -c "SELECT count(*) FROM courts"'

# 4. Cancella il database di prova e quello «prima» creato dal ripristino (il nome esatto lo stampa lo script)
docker compose exec db sh -c 'dropdb -U "$POSTGRES_USER" prova_ripristino'
docker compose exec db sh -c 'dropdb -U "$POSTGRES_USER" prova_ripristino_prima_<data>'
```

Se il conteggio è maggiore di zero, il backup è buono. Il database vero non viene mai toccato:
lo script lavora solo su `prova_ripristino`, `prova_ripristino_ripristino` e `prova_ripristino_prima_<data>`.

## Cambiare le password del database

> **Cambiare `POSTGRES_OWNER_PASSWORD` nel `.env` non cambia la password nel database.**

Le password dei ruoli si fissano nel volume al **primo avvio**. Se poi modifichi solo il `.env`,
`migrate` fallisce con «password authentication failed».

- `APP_DB_PASSWORD` (ruolo `palle_app`): basta cambiarla nel `.env` e riavviare con `docker compose up -d`.
  `migrate` la riapplica a ogni avvio.
- `POSTGRES_OWNER_PASSWORD` (ruolo proprietario): prima si cambia nel database, poi nel `.env`. Da eseguire sul server:

  1. Apri `psql` dentro il container. Il socket locale non chiede la password:

     ```bash
     docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
     ```

  2. Dentro `psql` scrivi `\password` e inserisci la nuova password due volte. Poi `\q`.
     (`\password` invia la password già protetta: non compare nei log.)
  3. Metti la **stessa** password nel `.env` e lancia `docker compose up -d`.

## Rotazione della chiave di cifratura

Serve se la chiave è stata esposta o come buona pratica. Da eseguire sul server:

1. Genera una nuova chiave (comando nel «Primo avvio»).
2. Nel `.env` **aggiungi** la nuova chiave **senza togliere la vecchia**: `ENCRYPTION_KEYS=1:<vecchia>,2:<nuova>`.
   Metti `ENCRYPTION_ACTIVE_KEY_ID=2`.
3. Riavvia: `docker compose up -d`.
4. Ricifra i dati con la chiave attiva:

   ```bash
   docker compose exec backend npm run keys:rotate
   ```

5. Fai un nuovo backup e conservalo con **entrambe** le chiavi. Togli la vecchia dal `.env` solo quando non ti servono più i backup vecchi:
   quei backup si leggono solo con la vecchia chiave.

## Reset di emergenza dell'admin

Se l'amministratore ha perso l'accesso. Da eseguire sul server, in un **terminale vero** (da script o pipe non funziona):

```bash
docker compose exec backend npm run admin:emergency-reset
```

Chiede tre conferme, crea una password temporanea e chiude tutte le sessioni dell'admin.

## Attivare l'HTTPS (server collegato a Internet)

Prima: un dominio che punta all'IP del server e le porte **80 e 443 aperte** sul firewall e sul router.

1. Nel `.env`:

   ```text
   DOMAIN=prenota.example.it
   APP_ORIGIN=https://prenota.example.it
   COOKIE_SECURE=true
   TRUST_PROXY=2
   COMPOSE_PROFILES=production
   ```

   `TRUST_PROXY=2` perché davanti al backend ci sono due proxy (Caddy e nginx). Con `1` il rate limit vedrebbe l'IP di Caddy per tutti.
   `COMPOSE_PROFILES=production` accende Caddy: così anche tutti gli altri comandi di questa guida
   (`docker compose up -d`, `down`, gli aggiornamenti) lo includono, senza doverlo ricordare ogni volta.
2. Avvia:

   ```bash
   docker compose up -d
   ```

3. Caddy ottiene da solo il certificato. Apri `https://<dominio>` e controlla che si veda il lucchetto.

`TRUST_PROXY` è il **numero di proxy** davanti al backend: `0` nessuno, `1` nginx (Docker), `2` Caddy + nginx. `true` non è accettato.
Non pubblicare mai la porta del backend: deve essere raggiungibile solo dai proxy.
Il backend si fida degli header dei proxy (l'IP del client) solo se arrivano da un indirizzo privato o locale:
nginx e Caddy stanno sulla rete privata di Docker, quindi va bene così.
Se cambi `FRONTEND_PORT`, cambia anche `APP_ORIGIN` (devono andare insieme).

## Uso in LAN senza HTTPS

Se il server è usato solo nella rete interna e non c'è un dominio. Nel `.env` metti:

```text
COOKIE_SECURE=false
APP_ORIGIN=http://<indirizzo-del-server>:8080
FRONTEND_BIND=0.0.0.0
```

Poi `docker compose up -d`. `FRONTEND_BIND=0.0.0.0` apre la porta 8080 agli altri dispositivi della rete (di default è `127.0.0.1`, solo il server).
Con Caddy e HTTPS (profilo `production`) lascia `FRONTEND_BIND=127.0.0.1`: Caddy raggiunge il frontend dalla rete interna di Docker.

> **Rischio:** senza HTTPS password e sessioni viaggiano in chiaro sulla rete. Chi è sulla stessa rete può leggerle.
> Usalo solo su una rete fidata, mai su Internet. Con `COOKIE_SECURE=true` e un indirizzo `http://` che non è `localhost`
> il browser rifiuta il cookie e nessuno riesce ad accedere: il backend lo segnala con un avviso all'avvio.

## Lavori automatici

Il backend esegue ogni minuto questi lavori (con un blocco nel database: una sola istanza alla volta):

- **fine fascia**: assegna lo strike alle prenotazioni finite e non pagate;
- **cancellazioni di account**: completa le richieste rimaste in attesa da prima dell'aggiornamento, quando il debito è saldato
  (le nuove richieste con un debito aperto sono rifiutate subito);
- **pulizia**: toglie le sessioni scadute o revocate da più di 30 giorni e le righe dell'outbox più vecchie di 90 giorni.

Le query al database hanno un limite di 30 secondi (10 per i blocchi): una query bloccata non ferma l'app.
Con `JOBS_ENABLED=false` nel `.env` i lavori si spengono.

## Note tecniche

- `ALTER ROLE ... PASSWORD` compare nei log di PostgreSQL se `log_statement` è `ddl` o `all`. Nella configurazione standard non lo è.
- `CREATE EXTENSION` richiede il ruolo proprietario: per questo le migrazioni usano `POSTGRES_OWNER_USER`.
- Il file `.env` contiene tutti i segreti: permessi stretti, mai in git, mai in una chat.

## Sviluppo e test E2E

Solo per chi lavora al codice. Il database di sviluppo gira in Docker (`compose.dev.yaml` lo pubblica su `127.0.0.1:5432`).

> **Se sul computer c'è un PostgreSQL installato che ascolta sulla porta 5432, il container `db` non riesce a pubblicare la porta**:
> resta in stato «Created» e il backend resta `unhealthy`. Mentre lavori a questo progetto **ferma quel servizio**.

Gli E2E (`npm run e2e`) richiedono lo stack costruito dal ramo che stai provando, con **`FEATURES` vuota** (come in produzione),
e due variabili d'ambiente:

- `E2E_ADMIN_EMAIL`: l'email dell'amministratore. Il suo accesso deve **coincidere** con questa email: se serve,
  impostala con `npm run admin:set-email -w @palle/backend`.
- `E2E_ADMIN_PASSWORD`: la password dell'admin. La preparazione dei dati (`e2e/helpers/prepare-data.ts`) scrive le credenziali
  in `e2e/.auth/`, cartella ignorata da git.

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d --build
E2E_ADMIN_EMAIL=admin@example.it E2E_ADMIN_PASSWORD='<password>' npm run e2e
```

## Notifiche

**Non ci sono Telegram né email.** I clienti non ricevono avvisi automatici: in caso di chiusura di un campo
è l'admin ad avvisarli (vedi la guida dell'amministratore). Per i mancati pagamenti c'è il pulsante «Avvisa», che scrive
un messaggio dentro l'app.
