# Piano 7 — Restyling («app pulita»)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dare all'app un aspetto serio e pulito: nuovi token e carattere, componenti comuni rinnovati, bacheca per sport, «Prezzi e informazioni» a schede, accesso e registrazione in una pagina, agenda della reception a calendario.

**Architecture:**
- Tutto nel frontend: il server non cambia.
- La logica nuova sta in due moduli puri e testati: `lib/board.ts` raggruppa le fasce per sport e `lib/agenda.ts` calcola le posizioni e i numeri del giorno. I componenti li usano soltanto.
- Il passaggio tra la lista per sport (telefono) e le colonne affiancate (`md` e oltre) è **solo CSS**: lo stesso DOM contiene tutte le colonne e sul telefono si vede solo quella scelta. Niente `matchMedia`, e i test vedono tutto.

**Tech Stack:** React 19, React Router 7, TanStack Query 5, Tailwind CSS 4 (`@theme`), i18next, Vitest 5 + Testing Library, Playwright (e2e).

**Spec:** `docs/superpowers/specs/2026-10-20-eventi-chiusure-restyling-design.md` (Parte B). Bozze approvate: `.superpowers/brainstorm/746-1792500573/content/` (`stile-generale.html` C, `griglia.html` 2, `info-e-accesso.html` B, `agenda-v2.html`).

## Global Constraints

- Prerequisito: il piano 6 è completato. Non esistono più `kind`, `label`, `seriesId` né la pagina Evento speciale.
- **Testo:** nessun testo sotto i 18 px. Niente `text-sm` o `text-xs`: c'è un test che lo controlla (`board.test.tsx`). La gerarchia si fa con peso, colore e spaziatura.
- **Controlli toccabili:** almeno 44 px (`min-h-11`).
- **Focus:** il focus visibile resta: `:focus-visible` con un contorno di 3 px.
- **Stato:** mai affidato al solo colore, va sempre anche scritto.
- **Contrasto:** WCAG 2.2 AA, verificato da `tokens.test.ts`.
- **Palette fissa:** `#043725` (brand), `#FBF1D6` (cream), `#93A670` (sage). Nuovi token: `surface #FFFDF7` e `canvas #F8F3E6`.
- **CSP** `default-src 'self'; style-src 'self'; font-src 'self'`:
  - niente risorse esterne e niente tag `<style>` creati a runtime;
  - le posizioni dinamiche passano dalla prop React `style`, che usa il CSSOM ed è ammessa.
- **Carattere:** Inter dal pacchetto `@fontsource-variable/inter`, installato con `npm install -E -w @palle/frontend`. Si prende l'ultima versione pubblicata da almeno 2 settimane, fissata esatta come gli altri pacchetti. `npm audit --audit-level=high` deve restare pulito.
- **Animazioni:**
  - solo CSS, 150–250 ms, curva `cubic-bezier(0.2, 0.7, 0.2, 1)`;
  - con `prefers-reduced-motion: reduce` si spengono tutte;
  - nessuna libreria nuova.
- **Lingue:**
  - ogni testo pubblico nuovo va in `public.json` per IT, EN, DE e FR, e `locales.test.ts` controlla che le chiavi coincidano;
  - il gestionale resta solo IT (`staff.json`).
- **Nomi degli sport** (`board.sport.*`):

  | Chiave | IT | EN | DE | FR |
  |---|---|---|---|---|
  | `calcio` | Calcio | Football | Fußball | Football |
  | `tennis` | Tennis | Tennis | Tennis | Tennis |
  | `canestro` | Canestro | Basketball | Basketball | Basket-ball |
  | `bocce` | Bocce | Bocce | Boccia | Boules |

  La rilettura DE e FR da un madrelingua è già nella checklist di rilascio.
- **Verifica finale:** `npm run verify` verde, `npm run smoke` e `npm run e2e` superati (Docker Desktop acceso).
- **Commit:** messaggi in italiano, chiusi da `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Due campi da tennis con prezzi diversi.** L'intestazione mostra «da 18,00 €». Se il campo scelto viene preso e l'altro costa diverso, non si prenota senza una nuova conferma. Test nel Task 5.
2. **Un giorno in cui tutte le fasce di oggi sono già iniziate, o uno sport tutto chiuso.** La colonna mostra un messaggio scritto («Nessun orario per questo giorno.») e non una lista vuota. Test nel Task 4.
3. **Il cliente arriva da ospite, accede e torna.** Dopo l'accesso deve riaprirsi la conferma dello stesso sport, ora e campo. Il parametro `sport` non deve perdersi. Test nel Task 4.
4. **Agenda con una cancellazione tardiva e una nuova prenotazione nella stessa fascia.** Nessuna sovrapposizione nel calendario: la tardiva sta nell'elenco sotto. Test nel Task 8.
5. **Tastiera nell'agenda.** «Incassa» e «Dettagli» sono raggiungibili con Tab anche se sono visivamente nascosti a riposo, e compaiono quando ricevono il focus. Test nel Task 8 (`user.tab()` fino al pulsante, poi `toHaveFocus`).

---

### Task 1: Fondamenta: token, carattere, animazioni

**Files:**
- Modify: `apps/frontend/src/index.css` (`@theme`, `@layer base`, keyframes, riduzione del movimento)
- Modify: `apps/frontend/src/main.tsx` (import del carattere)
- Modify: `apps/frontend/package.json`, `package-lock.json`
- Test: `apps/frontend/src/tokens.test.ts`

**Interfaces:**
- Produces, in Tailwind:
  - colori: `bg-surface`, `bg-canvas`, `border-line`;
  - ombre: `shadow-card` e `shadow-lift`;
  - animazioni: `animate-fade-up`, `animate-pop` e `animate-sheet` (dialogo che sale dal basso sul telefono);
  - la variabile CSS `--stagger` (in ms), letta da `animate-fade-up` come `animation-delay`.

- [ ] **Step 1: Scrivere i test che falliscono**

In `tokens.test.ts`:
- «brand su surface e su canvas ha contrasto ≥ 4,5»;
- «il testo degli stati è leggibile anche su surface», con lo stesso ciclo usato per il crema;
- «con la riduzione del movimento le animazioni si spengono»: il CSS contiene `@media (prefers-reduced-motion: reduce)` con `animation-duration: 0.01ms !important` e `transition-duration: 0.01ms !important`;
- «il carattere è Inter, servito dall'app»: il CSS contiene `--font-sans: 'Inter Variable'` e nessun `fonts.googleapis.com`.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/tokens.test.ts`
Expected: FAIL («Token mancante: surface»).

- [ ] **Step 3: Implementare**
- **`@theme`:**
  - aggiungere `--color-surface: #fffdf7`, `--color-canvas: #f8f3e6` e `--color-line: #043725` usato con opacità (`border-line/10`), il formato a 6 cifre che legge il test;
  - aggiungere le ombre `--shadow-card: 0 2px 10px rgb(4 55 37 / 0.07)` e `--shadow-lift: 0 6px 20px rgb(4 55 37 / 0.12)`;
  - aggiungere `--font-sans` e i tre `--animate-*` con i loro `@keyframes`;
- **Sfondo:** `body` passa a `bg-canvas`.
- **Carattere:** `import '@fontsource-variable/inter';` in `main.tsx`.

- [ ] **Step 4: Eseguire i test e la build**

Run: `npm test -w @palle/frontend -- src/tokens.test.ts && npm run build -w @palle/frontend`
Expected: PASS, e la build mette i file `.woff2` in `dist/assets/` (stessa origine, compatibili con la CSP).

- [ ] **Step 5: Commit**

```bash
git add apps/frontend/src/index.css apps/frontend/src/main.tsx apps/frontend/src/tokens.test.ts apps/frontend/package.json package-lock.json
git commit -m "feat(ui): token, carattere Inter e animazioni di base"
```

---

### Task 2: Componenti comuni e intestazione

**Files:**
- Modify: `apps/frontend/src/components/Button.tsx`, `fields.tsx`, `Alert.tsx`, `Modal.tsx`, `Loading.tsx`, `DayPicker.tsx`, `LanguageSelect.tsx`, `AppLayout.tsx`
- Modify: `apps/frontend/src/pages/staff/StaffLayout.tsx`, `BookingBadges.tsx`
- Test: `apps/frontend/src/pages/delete-account.test.tsx:63`, nuovo `apps/frontend/src/components/layout.test.tsx`

**Interfaces:**
- Le API dei componenti non cambiano: stesse prop, stessi ruoli e stesse etichette. Unica eccezione: `AppLayout` da ospite mostra un solo link «Accedi» (`nav.login`) e nessun link «Registrati».

**Aspetto** (valori dalle bozze, che chi realizza può ritoccare entro i limiti):
- **Button:**
  - `rounded-xl`, senza bordo spesso;
  - `primary` ha `bg-brand text-cream`; `secondary` ha `bg-surface text-brand ring-1 ring-line/20`;
  - `active:scale-[0.98]` con transizione di 150 ms.
- **Campi:** `rounded-xl bg-white ring-1 ring-line/20`, con `focus:ring-2 focus:ring-brand`. In caso di errore, `ring-busy-fg`.
- **Modal:**
  - pannello `bg-surface rounded-2xl shadow-lift`, senza `border-2`;
  - sfondo `bg-brand/50` con una sfocatura leggera (`backdrop-blur-sm`);
  - entrata `animate-sheet` sul telefono e `sm:animate-pop` da `sm` in su.
- **Alert:** scheda tenue con la tinta del tono e l'icona testuale esistente, se c'è. Senza bordo spesso.
- **DayPicker:** pulsanti a «pillola» in una barra scorrevole. Il giorno scelto è `bg-brand text-cream`, gli altri `bg-surface shadow-card`. Restano `role="group"`, `aria-pressed` e il testo «Oggi».
- **AppLayout:**
  - intestazione `bg-surface/90 backdrop-blur` fissa in alto (`sticky top-0`) con una linea `border-line/10`;
  - marchio = un quadratino arrotondato verde con un cerchio salvia (solo CSS, `aria-hidden`) più «Palle Girate»;
  - la voce di navigazione attiva è una pillola tenue (`bg-sage/25`) invece della sottolineatura;
  - da ospite: il link «Accedi» ha lo stile di un pulsante pieno arrotondato.
- **StaffLayout:** voci del menu come pillole. Quella attiva è `bg-brand text-cream`, le altre `hover:bg-sage/20`. Il conteggio delle richieste resta.
- **BookingBadges:** etichette `rounded-full` tenui, con gli stessi colori di stato.

- [ ] **Step 1: Scrivere i test che falliscono**

`layout.test.tsx`:
- «da ospite l'intestazione ha un solo collegamento per entrare»: nella navigazione «Menu principale» ci sono il link `Accedi` con `href="/accedi"` e nessun link «Registrati»;
- «la finestra di dialogo non usa bordi spessi»: un `Modal` di prova non ha la classe `border-2`.

In `delete-account.test.tsx:63` l'attesa diventa «compare Accedi (e non Registrati)».

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/components/layout.test.tsx src/pages/delete-account.test.tsx`
Expected: FAIL (c'è ancora «Registrati»).

- [ ] **Step 3: Implementare l'aspetto descritto sopra**

- [ ] **Step 4: Eseguire tutti i test del frontend**

Run: `npm test -w @palle/frontend`
Expected: PASS. Se un test vecchio cercava il link «Registrati» nell'intestazione, adattarlo all'intento: si entra da «Accedi».

- [ ] **Step 5: Commit**

```bash
git add apps/frontend/src
git commit -m "feat(ui): componenti comuni e intestazione nel nuovo stile"
```

---

### Task 3: Modello della bacheca per sport (`lib/board.ts`)

**Files:**
- Create: `apps/frontend/src/lib/board.ts`
- Create: `apps/frontend/src/lib/board.test.ts`
- Modify: `apps/frontend/src/test/fixtures.ts` (aggiungere `TENNIS2_ID` e il campo «Tennis 2» in `AVAILABILITY` e `INFO`, con prezzo 1200 come Tennis 1)

**Interfaces:**
- Consumes: `BoardCourt`, `BoardSlot` da `lib/types.ts`.
- Produces:

```ts
export type SportKey = 'calcio' | 'tennis' | 'canestro' | 'bocce';
export const SPORT_ORDER: readonly SportKey[]; // ['calcio', 'tennis', 'canestro', 'bocce']
export type RowStatus = 'free' | 'booked' | 'closed';
export interface SportRow {
  startsAt: string;
  endsAt: string;
  status: RowStatus;
  /** Campi liberi a quell'ora, in ordine di nome: il primo è quello che l'app propone. */
  freeCourts: BoardCourt[];
}
export interface SportColumn {
  sport: SportKey;
  courts: BoardCourt[];        // in ordine di nome
  minPriceCents: number;
  samePrice: boolean;          // true se tutti i campi dello sport costano uguale
  slotMinutes: number;
  rows: SportRow[];            // senza le fasce «past», in ordine di inizio
}
export function sportColumns(courts: readonly BoardCourt[], date: string): SportColumn[];
```

- [ ] **Step 1: Scrivere i test che falliscono**

Test in `board.test.ts`, con fixture costruite nel test e date fisse:
- «raggruppa per sport nell'ordine calcio, tennis, canestro, bocce e salta gli sport senza campi»;
- «due campi liberi alla stessa ora: stato free e freeCourts in ordine di nome». `freeCourts.map(c => c.name)` → `['Tennis 1', 'Tennis 2']`;
- «un campo libero e uno prenotato: free con un solo campo»;
- «tutti prenotati: booked; tutti chiusi: closed; uno chiuso e uno prenotato: booked»;
- «le fasce passate non compaiono»;
- «prezzi diversi: minPriceCents è il minore e samePrice è false»;
- «un campo senza quel giorno non rompe il raggruppamento»: un campo con `days` senza la data viene ignorato per quel giorno.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/lib/board.test.ts`
Expected: FAIL (modulo inesistente).

- [ ] **Step 3: Implementare `sportColumns`**

Le righe si raggruppano per `startsAt` dentro lo sport. `endsAt` si prende dalla prima fascia trovata con quell'inizio. I campi di uno sport condividono la griglia, perché la durata è fissata per sport.

- [ ] **Step 4: Eseguire i test**

Run: `npm test -w @palle/frontend -- src/lib/board.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/frontend/src/lib/board.ts apps/frontend/src/lib/board.test.ts apps/frontend/src/test/fixtures.ts
git commit -m "feat(bacheca): modello delle fasce raggruppate per sport"
```

---

### Task 4: Bacheca per sport

**Files:**
- Create: `apps/frontend/src/pages/board/SportBoard.tsx` (pulsanti degli sport più colonne)
- Delete: `apps/frontend/src/pages/board/AvailabilityTable.tsx`
- Modify: `apps/frontend/src/pages/BoardPage.tsx`
- Modify: `apps/frontend/src/i18n/locales/{it,en,de,fr}/public.json` (blocco `board`)
- Test: `apps/frontend/src/pages/board.test.tsx`

**Interfaces:**
- Consumes: `sportColumns`, `SportColumn`, `SportRow`, `SportKey` dal Task 3.
- Produces:
  - `SportBoard({ columns, selected, onSelectSport, canBook, onPick })`, dove `onPick: (column: SportColumn, row: SportRow) => void`;
  - parametri dell'indirizzo della bacheca: `day`, `sport`, `court`, `start`. `court` è il primo campo di `row.freeCourts` al momento del tocco.

**Testi nuovi in `board`** (IT, poi tradotti):
- `sport.*`: la tabella dei Global Constraints;
- `chooseSport`: «Scegli lo sport»;
- `freeCount_one`: «1 campo libero»; `freeCount_other`: «{{count}} campi liberi»;
- `fromPrice`: «da {{price}}»;
- `perSlot`: «{{price}} · {{duration}}»;
- `noRows`: «Nessun orario per questo giorno.»;
- `rowLabel`: «{{sport}}, {{time}}: {{status}}».

Si tolgono `tableCaption` e `timeColumn`, che non servono più. Lo stato di una riga con un campo solo usa i testi esistenti `status.free`, `status.booked` e `status.closed`. Con più campi e almeno uno libero usa `freeCount`.

**Struttura:**
- Sopra le colonne, un `role="group"` con il nome `chooseSport` e un pulsante per sport (`aria-pressed`), visibile solo sotto `md` (`md:hidden`).
- Ogni colonna è una `<section aria-labelledby>` con il titolo `h2` (nome dello sport) e la riga del prezzo. Sotto `md` si vede solo la colonna scelta (le altre `hidden md:flex`); da `md` in su le colonne sono affiancate (`md:grid md:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]`).
- Le righe stanno in un `<ul>` e ogni riga è un `<li>`:
  - se libera e prenotabile è un `<button>` con `aria-label` = `rowLabel`;
  - altrimenti un `<div>` con lo stesso testo visibile, sbiadito (`opacity-55`) e senza pulsante.
- Ogni riga mostra l'ora a sinistra (grande e in grassetto) e lo stato a destra in una pillola tenue.
- Le righe entrano con `animate-fade-up` e `--stagger` = `min(indice × 15, 180)` ms.
- Sport predefinito: il primo di `SPORT_ORDER` presente.

- [ ] **Step 1: Riscrivere i test della bacheca**

In `board.test.tsx`, al posto dei test sulla tabella:
- **«mostra per ogni sport gli orari con lo stato scritto».** Nella sezione «Tennis»:
  - la riga delle 12:00 è un pulsante «Tennis, 12:00: 2 campi liberi»;
  - quella delle 10:00 non è un pulsante e contiene «Prenotato»;
  - quella delle 11:00 contiene «Chiuso»;
  - le 09:00 (passata) non compaiono.
  - Nella sezione «Calcio» la riga delle 10:30 è un pulsante «Calcio, 10:30: Libero».
  - Se serve, adattare le fixture del Task 3 perché un orario abbia un campo libero e uno prenotato.
- **«sul telefono si sceglie lo sport».** Il gruppo «Scegli lo sport» ha «Calcio» e «Tennis». Cliccando «Tennis» il pulsante diventa `aria-pressed=true` e l'indirizzo contiene `sport=tennis`. Si verifica con il router di memoria.
- **«da anonimo, toccando un orario libero porta all'accesso e poi torna alla conferma dello stesso sport, ora e campo».** Adattare il test esistente: lo `state.from` contiene `sport=tennis`, `court=<TENNIS_ID>` e `start=`.
- **«uno sport senza orari per il giorno lo dice a parole».** Fixture con tutte le fasce di Calcio passate → la sezione Calcio contiene «Nessun orario per questo giorno.».
- **«al personale non offre la prenotazione»:** nessun pulsante dentro le sezioni.
- **Lingua:** il test «mostra stati, giorni e prezzi nella lingua scelta» passa a EN («Tennis, 12:00: 2 courts free» o la traduzione scelta) e «Football».
- **Restano, adattati:** «nessun testo sotto i 18 px», «con la tessera non attiva…» e «se la fascia viene presa da altri…», che il Task 5 completa.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/pages/board.test.tsx`
Expected: FAIL (non c'è il gruppo «Scegli lo sport»).

- [ ] **Step 3: Implementare `SportBoard` e collegarlo in `BoardPage`**

`BoardPage`:
- calcola `columns = sportColumns(courts, day)` e legge `sport` dall'indirizzo;
- in `pick(column, row)` salva `{ day, sport, court: row.freeCourts[0].courtId, start: row.startsAt }`;
- alla conferma passa il campo dell'indirizzo e le alternative (Task 5).

Fino al Task 5 il dialogo riceve il campo ritrovato da `court`, come oggi.

- [ ] **Step 4: Eseguire i test**

Run: `npm test -w @palle/frontend -- src/pages/board.test.tsx src/i18n/locales.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A apps/frontend/src
git commit -m "feat(bacheca): orari per sport al posto della tabella"
```

---

### Task 5: Conferma con campo scelto dall'app e nuovo tentativo

**Files:**
- Modify: `apps/frontend/src/pages/board/BookingDialog.tsx`
- Modify: `apps/frontend/src/pages/BoardPage.tsx`
- Modify: `apps/frontend/src/i18n/locales/{it,en,de,fr}/public.json` (blocco `booking`)
- Test: `apps/frontend/src/pages/board.test.tsx`

**Interfaces:**
- Produces: `BookingDialog({ court, alternatives, slot, cancellationWindowMinutes, onClose })`, dove:
  - `court` è il campo proposto;
  - `alternatives: BoardCourt[]` sono gli altri campi liberi dello stesso sport alla stessa ora, in ordine di nome, presi dalla riga di `sportColumns`.

**Comportamento:**
1. «Sì, prenota» invia `POST /api/me/bookings` con il campo corrente.
2. Se la risposta è un `ApiError` con codice `SLOT_TAKEN` e c'è un'alternativa:
   - con lo **stesso** `priceCents` del campo corrente → la nuova richiesta parte subito su quel campo, senza altri tocchi;
   - con un prezzo **diverso** → niente richiesta. Il dialogo mostra il nuovo campo e il nuovo prezzo nel riepilogo, con l'avviso `booking.switchedPrice`, e aspetta un nuovo «Sì, prenota».
3. Se non ci sono alternative, resta l'errore di oggi (`errors.SLOT_TAKEN`), senza nuovi tentativi.
4. Il messaggio finale nomina il campo effettivamente prenotato.

**Testi nuovi in `booking`:**
- `switched`: «{{taken}} è stato appena prenotato da qualcun altro: ti abbiamo dato {{court}}.»;
- `switchedPrice`: «{{taken}} è stato appena prenotato da qualcun altro. È libero {{court}} a {{price}}: vuoi prenotarlo?».

- [ ] **Step 1: Scrivere i test che falliscono**

In `board.test.tsx`:
- **«se il campo proposto viene preso, prenota da solo l'altro campo allo stesso prezzo».** Il primo POST con `courtId: TENNIS_ID` dà 409 `SLOT_TAKEN`, il secondo con `TENNIS2_ID` dà 201. Il messaggio finale contiene «Tennis 2» e il testo `switched`. Ci sono esattamente 2 POST.
- **«se l'altro campo costa diverso chiede di nuovo conferma».** «Tennis 2» costa 1500. Dopo il 409 c'è **un solo** POST, il dialogo mostra «Tennis 2», «15,00 €» e il testo `switchedPrice`. Un secondo «Sì, prenota» invia il POST con `TENNIS2_ID`.
- **Il test esistente «se la fascia viene presa da altri mostra il motivo e non permette di riprovare»** resta valido con un solo campo libero, cioè senza alternative.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/pages/board.test.tsx`
Expected: FAIL (un solo POST e nessun nuovo tentativo).

- [ ] **Step 3: Implementare**

Lo stato del dialogo è `{ current: BoardCourt; remaining: BoardCourt[]; switchedFrom: BoardCourt | null; needsReconfirm: boolean }`. Il nuovo tentativo a parità di prezzo parte in `onError` della mutation, al massimo una volta per alternativa.

- [ ] **Step 4: Eseguire i test**

Run: `npm test -w @palle/frontend -- src/pages/board.test.tsx src/i18n/locales.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/frontend/src
git commit -m "feat(bacheca): campo scelto dall'app, con nuovo tentativo solo a parità di prezzo"
```

---

### Task 6: «Prezzi e informazioni» a schede

**Files:**
- Modify: `apps/frontend/src/pages/board/FacilityInfo.tsx`
- Modify: `apps/frontend/src/i18n/locales/{it,en,de,fr}/public.json` (blocco `board`)
- Test: `apps/frontend/src/pages/board.test.tsx`

**Interfaces:**
- Consumes: `PublicInfo` (`courts` con `sport`, `active`, `priceCents`, `slotMinutes`; `hours`; `rules`), `SPORT_ORDER` e `SportKey` dal Task 3.

**Contenuto:**
- **Schede:** una per sport con almeno un campo attivo, nell'ordine di `SPORT_ORDER`. Ogni scheda ha il nome dello sport, «N campi · durata» (`board.courtsCount_one`/`_other`: «1 campo», «{{count}} campi») e il prezzo, oppure «da X €» se i prezzi differiscono. Le schede stanno in una griglia a 2 colonne sul telefono e a 4 da `md`.
- **Elenco** `<ul>` con quattro righe:
  - `board.hours` (già esistente);
  - `board.horizonShort`: «Prenoti fino a {{time}} prima»;
  - `board.cancelFree`: «Cancellazione gratuita fino a {{time}} prima» (da `cancellationWindowMinutes`, formattato con `format.duration`);
  - `board.cashAtDesk`: «Si paga in contanti alla reception, prima di giocare».
- **Testo della struttura:** compare in un paragrafo sotto, solo se esiste. `board.infoPlaceholder` si toglie.

- [ ] **Step 1: Scrivere i test che falliscono**
- **«Prezzi e informazioni mostra una scheda per sport e le regole in breve».** Si vedono «Tennis», «2 campi · 1 ora», «12,00 €», «Calcio», «1 campo · 90 minuti», «Cancellazione gratuita fino a 2 ore prima» e «Si paga in contanti alla reception, prima di giocare». I testi esatti delle durate sono quelli di `format.duration`.
- **«senza testo della struttura non mostra frasi segnaposto»:** `queryByText(/saranno presto disponibili/)` è null.
- **«con prezzi diversi nello stesso sport mostra da X €».**

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/pages/board.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementare**

- [ ] **Step 4: Eseguire i test**

Run: `npm test -w @palle/frontend -- src/pages/board.test.tsx src/i18n/locales.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/frontend/src
git commit -m "feat(bacheca): prezzi e informazioni a schede"
```

---

### Task 7: Accesso e registrazione in una pagina

**Files:**
- Create: `apps/frontend/src/pages/AuthPage.tsx`
- Modify: `apps/frontend/src/pages/LoginPage.tsx` → esporta `LoginForm` (solo modulo, senza titolo né contenitore). Modify: `RegisterPage.tsx` → esporta `RegisterForm`.
- Modify: `apps/frontend/src/router.tsx` (`accedi` → `<AuthPage mode="login" />`, `registrati` → `<AuthPage mode="register" />`)
- Modify: `apps/frontend/src/i18n/locales/{it,en,de,fr}/public.json` (blocchi `login` e `register`)
- Test: `apps/frontend/src/pages/login.test.tsx`, `register.test.tsx`

**Interfaces:**
- Produces: `AuthPage({ mode }: { mode: 'login' | 'register' })`.

**Struttura** (bozza B):
- Una scheda centrata (`max-w-md bg-surface rounded-2xl shadow-card`).
- **Accesso:** titolo h1 `login.title` («Accedi»; un titolo neutro, perché «Bentornato» è al maschile), poi il modulo, poi `login.firstTime` («Prima volta da noi?») e un link con stile di pulsante secondario `login.createAccount` («Crea un account») verso `/registrati`.
- **Registrazione:** titolo `register.title`, il modulo di oggi e il link `register.loginLink` verso `/accedi`. Il messaggio finale con il numero tessera resta identico.
- **Passaggio tra i due moduli:** `animate-fade-up` sul contenuto della scheda, con `key={mode}`.
- **Testi che si tolgono:** `login.noAccount` e `login.registerLink`, sostituiti da `firstTime` e `createAccount`.

- [ ] **Step 1: Scrivere i test che falliscono**
- **`login.test.tsx`, «la pagina di accesso offre di creare un account nella stessa pagina»:**
  1. su `/accedi` c'è il link «Crea un account» con `href="/registrati"`;
  2. cliccandolo compare il campo «Nome» e il pulsante «Registrati»;
  3. la scheda ha ancora la classe della scheda.
- **`register.test.tsx`, «dalla registrazione si torna all'accesso»:** il link «Accedi» porta a `/accedi` e mostra il campo «Email o nome utente».
- **I test di accesso e registrazione esistenti** devono passare senza modifiche alle loro attese.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/pages/login.test.tsx src/pages/register.test.tsx`
Expected: FAIL (manca «Crea un account»).

- [ ] **Step 3: Implementare**

- [ ] **Step 4: Eseguire i test, compresi quelli delle guardie**

Run: `npm test -w @palle/frontend -- src/pages/login.test.tsx src/pages/register.test.tsx src/auth/guards.test.tsx src/i18n/locales.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A apps/frontend/src
git commit -m "feat(accesso): accesso e registrazione in una pagina"
```

---

### Task 8: Agenda della reception a calendario

**Files:**
- Create: `apps/frontend/src/lib/agenda.ts`, `apps/frontend/src/lib/agenda.test.ts`
- Create: `apps/frontend/src/pages/staff/AgendaCalendar.tsx` (colonne, asse delle ore, blocchi e linea dell'ora attuale)
- Modify: `apps/frontend/src/pages/staff/AgendaPage.tsx` (testata, numeri del giorno, calendario ed elenco delle tardive; via `AgendaBooking` e la tabella)
- Modify: `apps/frontend/src/i18n/locales/it/staff.json` (blocco `agenda`)
- Test: `apps/frontend/src/pages/staff/agenda.test.tsx`

**Interfaces:**
- Consumes:
  - `AgendaEntry` e `isPayable` da `lib/staffTypes.ts`;
  - `usePublicInfo()` per `hours`;
  - `useAvailability()` per l'elenco dei campi, come oggi;
  - `localDateTime`.
- Produces in `lib/agenda.ts`:

```ts
export interface DaySummary { bookings: number; toCollectCents: number; unpaid: number }
/** bookings: attive; toCollectCents: somma di isPayable (attive e tardive); unpaid: paymentState 'unpaid_strike'. */
export function daySummary(entries: readonly AgendaEntry[]): DaySummary;
export function splitEntries(entries: readonly AgendaEntry[]): { calendar: AgendaEntry[]; lateCancelled: AgendaEntry[] };
/** Posizione in percentuale dell'altezza della giornata [open, close). Taglia ai bordi i blocchi che escono dalla giornata. */
export function blockPosition(entry: Pick<AgendaEntry, 'startsAt' | 'endsAt'>, open: Date, close: Date): { topPct: number; heightPct: number };
export function nowPosition(now: Date, open: Date, close: Date): number | null; // null fuori dalla giornata
```

**Struttura e testi** (`staff.json` → `agenda`):
- **Testata:**
  - titolo `{giorno}`;
  - i pulsanti `previousDay`, `today` e `nextDay` con i testi esistenti in `staff.json`, più il campo data. Si spostano nella stessa riga del titolo da `md` in su;
  - tre schede di numeri, come `<dl>`, con le etichette `summaryBookings` «Prenotazioni», `summaryToCollect` «Da incassare» e `summaryUnpaid` «Non pagate».
- **Calendario:**
  - una `<section aria-labelledby>` per campo con il titolo `h3` (nome e durata della fascia);
  - dentro, `<ul aria-label="Prenotazioni di {campo}">` con un `<li>` per blocco, posizionato con `style={{ top: `${topPct}%`, height: `${heightPct}%` }}`;
  - ogni blocco contiene il nome (link alla scheda cliente), l'orario, il prezzo, i `BookingBadges` e uno `<span className="sr-only">{courtName}</span>`, che serve anche all'e2e;
  - asse delle ore a sinistra, dall'apertura alla chiusura, una tacca ogni ora;
  - altezza della giornata: 64 px per ora, con scorrimento orizzontale e la colonna delle ore fissa sugli schermi stretti.
- **Azioni:**
  - «Incassa» e «Dettagli» sono nel DOM, con le `aria-label` di oggi;
  - a riposo: `opacity-0`; con `group-hover`, `group-focus-within` o `data-open` del blocco: `opacity-100`;
  - un tocco sul blocco (fuori dai pulsanti e dal link) attiva e disattiva `data-open`.
- **Linea dell'ora attuale:** solo se il giorno mostrato è oggi. Si aggiorna con `setInterval` ogni 60 s, pulito allo smontaggio. È `aria-hidden`.
- **Elenco delle tardive:** `<ul aria-label="Cancellazioni tardive da incassare">` sotto il calendario, solo se non è vuoto, con titolo h3 `lateTitle` «Cancellazioni tardive da incassare». Le righe hanno la stessa scheda e le stesse azioni.
- **Testi che si tolgono:** `busyUntil`, più `time` se non è più usato.

- [ ] **Step 1: Scrivere i test che falliscono**

`agenda.test.ts`:
- `daySummary`: 2 attive (una `due` da 1800 e una `paid`) e 1 tardiva `due` da 1200 → `{ bookings: 2, toCollectCents: 3000, unpaid: 0 }`; una `unpaid_strike` conta in `unpaid`;
- `splitEntries`: le `late_cancelled` vanno in `lateCancelled`;
- `blockPosition` con giornata 09:00–22:00 (13 h): 10:00–11:00 → `topPct ≈ 7.692`, `heightPct ≈ 7.692`; un blocco che inizia alle 08:00 viene tagliato a `topPct 0`;
- `nowPosition`: prima dell'apertura `null`, a metà giornata `50`.

`agenda.test.tsx`, che sostituisce «mostra i campi in colonna e le fasce in riga…»:
- **«mostra un calendario per campo con chi ha prenotato, orario, tessera e stato del pagamento».** Nella sezione «Tennis 1» la lista «Prenotazioni di Tennis 1» ha un elemento con «Mario Rossi» (link alla scheda), «10:00–11:00» e «Da pagare».
- **«in testa mostra prenotazioni, da incassare e non pagate».**
- **«le cancellazioni tardive stanno in un elenco a parte e non nel calendario».** Una tardiva e un'attiva alla stessa ora sullo stesso campo: il calendario ha un solo elemento, l'elenco «Cancellazioni tardive da incassare» uno.
- **«Incassa si raggiunge con la tastiera»:** `user.tab()` fino al pulsante «Incassa: …» → `toHaveFocus()`.
- **Restano, adattati alla nuova struttura:** i test esistenti su giorno vuoto, cambio di giorno, «Incassa» con conferma, «No, torna indietro», errore d'incasso e «Dettaglio».

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/lib/agenda.test.ts src/pages/staff/agenda.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementare `lib/agenda.ts`, poi `AgendaCalendar` e la nuova `AgendaPage`**

- [ ] **Step 4: Eseguire i test**

Run: `npm test -w @palle/frontend -- src/lib/agenda.test.ts src/pages/staff/agenda.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A apps/frontend/src
git commit -m "feat(gestionale): agenda a calendario con numeri del giorno e cancellazioni tardive a parte"
```

---

### Task 9: Pulizia, e2e, documenti e verifica finale

**Files:**
- Modify: qualsiasi file in `apps/frontend/src/pages/**` che usi ancora contenitori con `border-2 border-brand` o `border-2 border-sage`, come le schede dell'area cliente, la tessera nella registrazione e i risultati di ricerca. Diventano `bg-surface rounded-2xl shadow-card`. **Non** si toccano la tessera stampabile (`CardPrintPage`) né le regole di stampa.
- Modify: `e2e/tests/board-privacy.spec.ts` (niente più tabella: c'è la sezione di uno sport con righe «Prenotato» e nessun nome), `e2e/tests/full-journey.spec.ts`:
  - `findFreeSlot` cerca i pulsanti `/^[^,]+, \d{2}:\d{2}: /` dentro le sezioni;
  - il campo e l'orario si leggono dal dialogo di conferma, non più dall'etichetta.
- Modify: `docs/guida-reception.md` (sezione Agenda: blocchi, numeri del giorno, tardive a parte, azioni al passaggio o al tocco), `README.md` se descrive la bacheca, `HANDOFF_PalleGirate_v2.md` (sezione 0: piano 7 fatto).

- [ ] **Step 1: Cercare gli stili vecchi**

Run: `grep -rn "border-2 border-brand\|border-2 border-sage" apps/frontend/src --include=*.tsx`
Expected dopo la pulizia: restano solo `CardPrintPage.tsx` ed eventuali usi intenzionali, ciascuno con un commento che spiega perché.

- [ ] **Step 2: Aggiornare gli e2e e i documenti**

- [ ] **Step 3: Verifica completa**

Run: `npm run verify`
Expected: tutto verde.

Run: `npm run smoke`
Expected: ultima riga `Smoke test superato.`

Run: `npm run e2e`
Expected: 3 file, tutti superati, `cspGuard` senza violazioni (verifica che il carattere e gli stili dinamici rispettino la CSP).

- [ ] **Step 4: Controllo a occhio**

Avviare l'app (`docker compose up -d --build`, http://localhost:8080) e guardare a 390 px e a 1280 px:
- bacheca, conferma, accesso, area cliente;
- agenda, chiusura del campo;
- con «riduci movimento» attivo nel sistema.

Annotare nel messaggio finale cosa si è visto. Lo screenshot non va committato.

- [ ] **Step 5: Commit**

```bash
git add -A apps/frontend e2e docs README.md HANDOFF_PalleGirate_v2.md
git commit -m "chore(ui): stili residui, e2e e documenti allineati al nuovo aspetto"
```
