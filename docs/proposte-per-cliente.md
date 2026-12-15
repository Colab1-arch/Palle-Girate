# Proposte per il cliente — ASD Palle Girate

Funzioni già realizzate che non erano nelle richieste iniziali (`specifiche_corrette.txt` e note Q&A).
Il codice resta nell'app ma è **nascosto dall'interfaccia**: si attiva solo se il cliente lo chiede.
Da presentare dopo il mockup finale.

Stato: bozza, aggiornata il 2026-12-14.

Ogni funzione indica tra parentesi il suo nome nella variabile `FEATURES` (vedi «Interruttori delle funzioni» in `docs/operations.md`).

## Funzioni già pronte

### 1. Storico delle operazioni, report ed export (in parte pronto)
- **Cosa c'è già:** l'app registra internamente cosa è stato fatto e quando (prenotazioni, incassi, condoni).
- **Cosa va costruito:** le schermate per consultare lo storico, i report su occupazione dei campi e incassi per periodo, l'export di prenotazioni, clienti e pagamenti in Excel (CSV/XLSX). Per sapere anche *chi* ha fatto cosa servono gli account separati (proposta 11).
- **Perché può servire:** controllare la cassa a fine giornata o a fine stagione, risolvere contestazioni («quando è stato registrato quel pagamento?»).

### 2. Contestazioni e assistenza (`disputes`)
- **Cosa fa:** il cliente invia dall'app una contestazione (su una prenotazione, un pagamento o uno strike) o una richiesta di aiuto. Lo staff le vede nel gestionale e l'admin le chiude come accolte o respinte.
- **Perché può servire:** le contestazioni restano scritte e non si perdono tra telefono e bar.

### 3. Chiusura dei campi (`closures`)
- **Cosa fa:** lo staff dichiara un campo chiuso per un periodo (manutenzione, maltempo). Le prenotazioni in quel periodo vengono annullate senza costi e la bacheca mostra «Chiuso».
- **I rimborsi restano sempre accesi:** la lista «Rimborsi da effettuare» non dipende da questo interruttore, perché la usano anche la cancellazione dell'account e la cancellazione straordinaria dell'admin.
- **Perché può servire:** gestire lavori o imprevisti senza cancellare le prenotazioni una per una.

### 4. Prenotazioni speciali: per un cliente e ricorrenti (`customer_special`, `series`)
- **Cosa fa:** la prenotazione con etichetta («Evento scuola»), a durata libera e con il prezzo deciso dall'admin, c'è già. In più, lo staff può intestare una prenotazione speciale a un cliente, anche lunga più fasce e senza i limiti del socio. Le serie ricorrenti creano la stessa prenotazione ogni settimana (es. «corso il martedì alle 18»).
- **Perché può servire:** eventi, corsi, scuole e squadre fisse.

### 5. Strike manuali (`manual_strikes`)
- **Cosa fa:** lo staff assegna uno strike a mano, con un motivo.
- **Perché può servire:** gestire comportamenti scorretti non legati ai pagamenti.

### 6. Sostituzione della tessera (`card_replacement`)
- **Cosa fa:** in caso di smarrimento la tessera si sostituisce con una nuova, con un nuovo numero, mantenendo strike e debiti del cliente.
- **Perché può servire:** la vecchia tessera smette di funzionare subito, così nessuno può usarla al posto del titolare.

### 7. Prezzi, orari e informazioni modificabili (`price_hours`, `facility_info`)
- **Cosa fa:** l'admin cambia prezzi e orari di apertura per ogni campo. Le prenotazioni già fatte mantengono il prezzo vecchio. Si possono scrivere informazioni sulla struttura in 4 lingue.
- **Perché può servire:** cambi di tariffa o orari estivi senza chiamare lo sviluppatore.

### 8. Reset di emergenza dell'admin
- **Cosa fa:** se l'admin dimentica la password, un comando sul server ne genera una temporanea.
- **Perché può servire:** non restare chiusi fuori dal gestionale.

### 9. Lingue in più (`extra_languages`)
- **Cosa fa:** oltre a italiano e inglese, bacheca e area cliente sono anche in tedesco e francese.
- **Perché può servire:** turisti stranieri. I testi vanno fatti rileggere da un madrelingua.

### 10. Registrazione online (`registration`)
- **Cosa fa:** il cliente crea l'account da casa con i suoi dati e la sua password. La tessera resta in attesa finché non passa ai campi, dove l'admin la attiva.
- **Perché può servire:** al campo si fa prima, perché i dati sono già inseriti.

### 11. Account separati per chi lavora al gabbiotto (`reception`)
- **Cosa fa:** oltre all'admin, ogni persona del gabbiotto ha un suo account «reception». Fa il lavoro di tutti i giorni (prenotazioni, pagamenti, nuovi clienti) ma non le eccezioni (condoni, annulli, cancellazioni straordinarie, prezzi), che restano all'admin.
- **Perché può servire:** non serve condividere la password dell'admin, e se lo storico è attivo si sa chi ha fatto cosa.

## Da confermare col cliente

Punti che non possiamo decidere noi.
- **Sito esistente** (§11, n. 9): l'app delle prenotazioni sta su un indirizzo suo (per esempio `prenota.asdpallegirate.it`) e il sito ASDPalleGirate.it ha un pulsante «Prenota» che la apre. Va bene così? Chi gestisce il dominio e il sito, per creare l'indirizzo e aggiungere il pulsante?
- **Account admin condiviso** (§11, n. 14): la password la conosce chi lavora al gabbiotto; va cambiata quando qualcuno smette. Le modifiche ai prezzi restano annotate con data e motivo, non con il nome di chi le ha fatte.
- **Privacy e conservazione dei dati** (§11, n. 13): serve il testo dell'informativa (l'ASD probabilmente ne ha già una per i soci, da estendere all'app) e quanto tempo conservare i dati, da definire prima della messa online.

## Idee emerse dalle note del cliente, non ancora realizzate

- **Consiglio meteo:** quando si prenota, l'app guarda le previsioni e consiglia se conviene giocare.
- **Pagamento online:** citato come possibilità futura.
