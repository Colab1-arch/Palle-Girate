# Confronto requisiti originali ↔ app (2026-12-14)

Fonti: `specifiche_corrette.txt` (65 requisiti; identico a `Requirements_ASD_Palle_Girate.md` e `message.txt`),
note Q&A del cliente (`docs/note-qa-cliente.md`), spec della v1 (`docs/superpowers/specs/2026-10-13-palle-girate-design.md`)
e codice.

Legenda: ✅ c'è · 🟡 in parte · ❌ manca · ❓ da confermare col cliente · ➖ diverso per scelta (già deciso).

Nota: la v1 è stata costruita da `requirments.txt` e `HANDOFF_PalleGirate_v2.md`, non da queste specifiche:
da lì vengono le fasce fisse, i dati in più e le altre funzioni in più.

## Orari (REQ-TIME)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| TIME-01 | Tutti i giorni, festivi inclusi | ✅ | |
| TIME-02 | Apertura 08:00–23:00 | ✅ | L'ultima fascia finisce entro le 23:00 |
| TIME-03 | Inizi ogni 15 minuti | ❌ | Fasce fisse (calcio 08:00, 09:30…; altri ogni ora). Le note Q&A lo confermano: «9-9:15 ecc». **M1** |
| TIME-04 | Calcio 90 min, altri 60 | ✅ | |
| TIME-05 | Niente sovrapposizioni sullo stesso campo | ✅ | |
| TIME-06 | Occupato e libero ben visibili | ✅ | |

## Prenotazioni (REQ-BOOK)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| BOOK-01 | Al massimo 14 giorni prima | ✅ | |
| BOOK-02 | Niente doppie prenotazioni | ✅ | Con test di concorrenza |
| BOOK-03 | Controllo di abilitazione, tessera valida e limiti | 🟡 | «Valida» = attiva; la scadenza non esiste (**M2**) |
| BOOK-04 | Limite di 3 (interpretazione provvisoria: 3 attive nei 14 giorni) | ✅ ❓ | Come l'interpretazione provvisoria. Le note dicono «3 all'attivo sulla giornata» e «max tre per utente» |
| BOOK-05 | Prenotazioni dell'admin a suo nome senza limiti | ✅ | Prenotazione con etichetta |
| BOOK-06 | Il socio sceglie campo, data e ora | ✅ | Dalla tabella della bacheca (punto 3 delle migliorie) |
| BOOK-07 | Dettagli e costo prima di confermare | ✅ | |
| BOOK-08 | Prenotazione legata a utente, campo, data e ora | ✅ | |
| BOOK-09 | L'admin prenota per conto di un socio | ✅ | Admin e reception |
| BOOK-10 | Intestata al socio che la usa | ✅ | |
| BOOK-11 | L'admin prenota a nome proprio | ✅ | Etichetta |
| BOOK-12 | Prenotazione dell'admin ceduta a un socio (caso da definire) | ✅ ❓ | L'etichetta fa da nota |

## Tessera (REQ-MEM)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| MEM-01 | Tessera obbligatoria per prenotare | ✅ | |
| MEM-02 | Quota di 5 € per emissione e rinnovo, pagata di persona | ❌ | **M3** → punto 1 |
| MEM-03 | Data di inizio e fine validità | ❌ | Le tessere non hanno date. **M2** |
| MEM-04 | L'admin crea l'account insieme alla tessera | ✅ | Creazione in reception con password temporanea |
| MEM-05 | Rinnovo di persona, registrato dall'admin | ❌ | **M2** |
| MEM-06 | Tessera scaduta: vede la bacheca, non prenota | 🟡 | Vale per tessera in attesa o bloccata; la scadenza non c'è. **M2** |
| MEM-07 | Messaggio «Tessera scaduta» | ❌ | **M2** |
| MEM-08 | Niente prenotazioni oltre la scadenza | ❌ | **M2** |
| MEM-09 | Avviso di scadenza vicina (nice to have) | ❌ | **M2** |

Le note Q&A non parlano di quota né di scadenza: vengono dalle altre note di raccolta citate come fonte delle specifiche.
La durata usuale della tessera è una domanda aperta delle specifiche (§11, n. 12).

## Interfaccia (REQ-UI)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| UI-01 | Bacheca senza login | ✅ | |
| UI-02 | Comoda da smartphone | ✅ | |
| UI-03 | Gestione su schermo grande | ✅ | |
| UI-04 | Italiano e inglese | ✅ | |
| UI-05 | Francese, tedesco (desiderabile) | ➖ | Fatte, da nascondere e proporre |
| UI-06 | Bacheca comprensibile | ✅ | |

## Cancellazione (REQ-CAN)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| CAN-01 | Gratis con almeno 2 ore di anticipo | ✅ | |
| CAN-02 | Sotto le 2 ore: costo dovuto, fascia liberata | ✅ | |
| CAN-03 | Bacheca aggiornata subito | ✅ | Si aggiorna ogni 60 s e quando si torna sulla pagina |

## Mancata presentazione (REQ-NS)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| NS-01 | Costo dovuto | ✅ | Strike automatico a fine fascia se non pagato |
| NS-02 | Prenotazione e socio identificabili, debito recuperabile | ✅ | Lista «Non pagate», «Salda tutto» |
| NS-03 | Nessuno usa il campo in automatico | ✅ | |
| NS-04 | L'admin libera il campo durante la sessione | ❌ | Dopo l'inizio nessuno può cancellare. Le note lo vogliono anche fuori dalla sessione («cancella e ricrea»). **M5** |

## Cancellazioni e spostamenti dell'admin (REQ-ADM) — nuovo, non era nell'elenco di ottobre
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| ADM-01 | L'admin cancella la prenotazione di un socio per un'esigenza straordinaria | 🟡 | Cancella con le stesse regole del socio: sotto le 2 ore resta dovuto (serve poi un condono), dopo l'inizio non si può. Senza costi si fa solo con la chiusura del campo, che è da nascondere (E5). **M7** |
| ADM-02 | L'admin la sposta a una data successiva | 🟡 | Lo staff sposta con le regole del socio: almeno 2 ore prima e non pagata. **M7** |
| ADM-03 | Motivo della cancellazione (nice to have) | ❌ | Nessun campo per il motivo. **M7** |

## Pagamenti e penalità (REQ-PAY)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| PAY-01 | Niente pagamenti online | ✅ | |
| PAY-02 | Contanti | ✅ | |
| PAY-03 | Pagato / non pagato per ogni prenotazione | ✅ | Lo vede anche il cliente (la «voce extra» delle note) |
| PAY-04 | L'admin cambia lo stato del pagamento | ✅ | Pagamento, condono, annullo pagamento |
| PAY-05 | Debito saldato dopo | ✅ | |
| PAY-06 | Avviso alla prima penalità | 🟡 | Il cliente vede lo strike nell'app; nessun avviso inviato. **M4** |
| PAY-07 | Blocco alla seconda penalità | ✅ | 2 strike attivi |
| PAY-08 | L'admin annulla debito o penalità | ✅ | Condono e rimozione strike |
| PAY-09 | Al blocco, eliminare le prenotazioni future | ❌ | Verificato: non succede. Lo staff può cancellarle una per una, con le regole del socio. **M6** |
| PAY-10 | Blocco al 3° mancato pagamento in casi eccezionali | ❓ | L'app blocca a 2 |

## Notifiche (REQ-NOT)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| NOT-01 | Notifiche avviate a mano dall'admin | ❌ | Nessuna notifica (D21). **M4** |
| NOT-02 | Avvisare un utente per un pagamento mancato | ❌ | Lo staff vede il telefono nella scheda cliente. Le note: «dovrebbe essere contattato». **M4** |

## Ruolo admin (REQ-ADMIN)
| Req | Cosa chiede | Stato | Nell'app |
|---|---|---|---|
| ADMIN-01 | Un solo ruolo admin, niente super admin | ✅ | |
| ADMIN-02 | Un unico account admin condiviso | ➖ | Un admin più account reception separati. Deciso il 2026-12-14 di allinearsi: reception nascosta |
| ADMIN-03 | L'admin gestisce tessere, prenotazioni, rinnovi, pagamenti, penalità, cancellazioni, notifiche | 🟡 | Mancano rinnovi (M2) e notifiche (M4) |
| ADMIN-04 | Admin senza limiti sulle prenotazioni a suo nome | ✅ | |
| ADMIN-05 | Nessun audit log richiesto | ➖ | C'è, da nascondere e proporre (E2) |

## Non funzionali (REQ-NFR)
| Req | Cosa chiede | Stato |
|---|---|---|
| NFR-01 | Facile anche per chi è poco pratico | ✅ (le migliorie 2, 3, 5, 6, 7 la migliorano) |
| NFR-02 | Smartphone e schermo grande | ✅ |
| NFR-03 | Disponibilità sempre coerente | ✅ |
| NFR-04 | Almeno IT ed EN | ✅ |
| NFR-05 | Periodo estivo intenso | ✅ |

## Totale
- ✅ 43 · 🟡 6 · ❌ 12 · ➖ 3 · ❓ 1 (PAY-10) = 65. Anche BOOK-04 e BOOK-12 ci sono, ma la regola va confermata col cliente.
- Le mancanze rientrano in M1–M7: M7 (cancellazione e spostamento straordinario dell'admin) è nuovo.
