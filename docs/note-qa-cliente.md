# Note Q&A del cliente (testo originale)

Note grezze raccolte dal cliente, incollate dall'utente il 2026-10-30 e di nuovo il 2026-12-14.
Testo riportato così com'è, refusi compresi. I requisiti ricavati da queste e da altre note sono in
`specifiche_corrette.txt` (uguale a `Requirements_ASD_Palle_Girate.md`).

---

Palle rotanti

1 calcio
2 tennis
1 boccie
1 basket

Q&A:

Cosa vuole il cliente?
Deve funzionare su android?
Si anche su ios, no necessità di fare prenotazione dal telefono, ma che si possano vedere i campi occupati.

Deve fare il bar o il cliente la prenotazione?
Utente fa la prenotazione da solo e vedere se sono disponibili, una bacheca per la giornata che fa vedere se occupati e in che orari.

Clienti esteri?
C'è bisogni di una versione in italiano e una inglese.

tempo prenotazione?
Campo da calcio dura 90 min, campo da tennis 60 min, campo basket e boccie 60 min, una persona può prenotare non può avere più di 3 prenotazioni all'attivo sulla giornata.
quanto spesso sono prenotati?
Sempre c'è gente d'estate maggiormente

ci sono abbonamenti?
No pacchetti abbonamenti, si può prenotare fino alle prossime due settimane non oltre.

Cosa serve per prenotare?
Nome cognome numero tessera e mail, eccetto per la mail basta mettere la tessera che contiene questi dati(obbligatoria per fare prenotazione), tutti possono vedere la bacheca anche senza tessera. si può fare un account che sia collegato alla tessera da capire come gestire la password account.

Quanto prima si può cancellare una prenotazione senza penale?
Due ore prima massimo, se fatta dopo si paga l'intera prestazione. Per i no show c'è sempre una persona che controlla se si presenta il cliente e controlla se il cliente ha pagato(attualemente in contanti ma volendo si può implementare il pagamento su la webapp). Il campo rimane prenotato e nessuno può usarlo anche se non si presenta(bisogna fare un admin che possa sbloccare i campi per renderli disponibili ad altre persone anche se erano occupate, cancella e ricreare le prenotazioni).

Tesserato può spostare da un un tipo di campo ad un altro?
Sì solo se l'altro campo è libero, ricordando il vicolo delle due ore per il disdire

Un utente può prenotare quanti campi? Max tre prenotazioni di campi per utente

Fascie orarie?
dalle 8 alle 23 tutti i giorni anche festivi, nelle prenotazioni hanno fascie orarie da cui far partire la prenotazione è di 15min (9- 9:15 ecc)

Vincoli sui numeri di persone che si presentano?
NO nessun vincolo.

Pagamenti?
Il cliente paga di persona, prima di entrare in campo, non esistono utenti non paganti(volendo voce extra per voce pagata o non pagata dal sito), se dovesse esserci un utente non pagante dovrebbe essere contattato per dire che deve pagare .

scala delle conseguenze? se la prima volta che non paghi hai uno strike al secondo perdi la possibilità di prenotare, solo dopo aver pagato le prestazioni può tornare a prenotare (admin può modificare questi strike e cambiare se è stato pagato o meno il servizio).

Quanto costa la prenotazione?
60 euro 90 min per il campo da calcio, tennis 18 euro 60min, bascket 25 per 60 min, boccie 10 per 60 min.

bacheca? dice la situazione in tempo in reale delle prenotazione, non puoi sapere chi ha prenotato.

EXTRA: Fai che in base a quando prenoti parte uno script che si collega al meteo e ti consiglia se conviene o non conviene prenotare.
