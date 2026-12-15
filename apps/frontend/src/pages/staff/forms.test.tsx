import { FEATURES } from '@palle/shared';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, CALCIO_ID, INFO, rome, TENNIS_ID, TODAY, TOMORROW } from '../../test/fixtures';
import { meAs, featuresOn, mockApi, renderApp } from '../../test/render';
import { CUSTOMER_ID, staffCustomer } from '../../test/staffFixtures';

function staffApi(extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/public/features': featuresOn(...FEATURES),
    'GET /api/auth/me': meAs('reception'),
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    'GET /api/public/info': { body: INFO },
    ...extra,
  });
}

/** Il segreto non compare in nessun valore degli archivi del browser. */
function expectNotStored(secret: string) {
  for (const storage of [localStorage, sessionStorage]) {
    for (let i = 0; i < storage.length; i += 1) expect(storage.getItem(storage.key(i) ?? '') ?? '').not.toContain(secret);
  }
}

describe('gestionale: nuovo cliente', () => {
  it('controlla i dati con lo schema condiviso e non invia nulla se sono sbagliati', async () => {
    const calls = staffApi();
    const { user } = renderApp('/gestionale/nuovo-cliente');
    await user.type(await screen.findByLabelText('Nome'), 'Anna');
    await user.type(screen.getByLabelText('Email'), 'non-un-indirizzo');
    await user.click(screen.getByRole('button', { name: 'Crea il cliente' }));

    expect((await screen.findAllByText('Controlla questo campo.')).length).toBeGreaterThanOrEqual(3);
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nome')).toHaveAttribute('aria-invalid', 'false');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('crea il cliente e mostra numero tessera, password temporanea e «Stampa tessera»', async () => {
    const calls = staffApi({
      'POST /api/staff/customers': {
        status: 201,
        body: { customerId: CUSTOMER_ID, cardNumber: 'ABCDEF1234', cardValidUntil: '2027-12-13', temporaryPassword: 'Tmp-Pass-4821' },
      },
    });
    const { user } = renderApp('/gestionale/nuovo-cliente');
    await user.type(await screen.findByLabelText('Nome'), 'Anna');
    await user.type(screen.getByLabelText('Cognome'), 'Verdi');
    await user.type(screen.getByLabelText('Data di nascita'), '1985-03-02');
    await user.type(screen.getByLabelText('Email'), 'Anna@Example.com');
    await user.type(screen.getByLabelText('Telefono'), '333 123 4567');
    await user.click(screen.getByRole('button', { name: 'Crea il cliente' }));

    expect(await screen.findByRole('heading', { name: 'Cliente creato' })).toBeInTheDocument();
    expect(screen.getByText('ABCDEF1234')).toBeInTheDocument();
    expect(screen.getByText('Tessera valida fino al 13/12/2027')).toBeInTheDocument();
    expect(screen.getByText('Tmp-Pass-4821')).toHaveClass('text-4xl');
    expect(screen.getByRole('link', { name: 'Stampa tessera' })).toHaveAttribute('href', `/gestionale/tessera/${CUSTOMER_ID}`);
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      firstName: 'Anna', lastName: 'Verdi', birthDate: '1985-03-02', email: 'anna@example.com', phone: '3331234567', locale: 'it',
    });

    // «Nuovo cliente» riparte da un modulo vuoto e la password non si rivede.
    await user.click(screen.getByRole('button', { name: 'Nuovo cliente' }));
    expect(await screen.findByLabelText('Nome')).toHaveValue('');
    expect(screen.queryByText('Tmp-Pass-4821')).not.toBeInTheDocument();
    expectNotStored('Tmp-Pass-4821');
  });

  it('se l\'email esiste già lo dice con parole pensate per la reception', async () => {
    staffApi({ 'POST /api/staff/customers': { status: 409, body: { error: { code: 'EMAIL_TAKEN', details: { fields: ['email'] } } } } });
    const { user } = renderApp('/gestionale/nuovo-cliente');
    await user.type(await screen.findByLabelText('Nome'), 'Anna');
    await user.type(screen.getByLabelText('Cognome'), 'Verdi');
    await user.type(screen.getByLabelText('Data di nascita'), '1985-03-02');
    await user.type(screen.getByLabelText('Email'), 'anna@example.com');
    await user.type(screen.getByLabelText('Telefono'), '3331234567');
    await user.click(screen.getByRole('button', { name: 'Crea il cliente' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Esiste già un cliente con questa email.');
  });
});

describe('gestionale: tessera stampabile', () => {
  it('la tessera stampata ha nome, cognome, data di nascita e codice, e nessun QR', async () => {
    staffApi({ [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer() } });
    renderApp(`/gestionale/tessera/${CUSTOMER_ID}`);

    const card = await screen.findByRole('article', { name: 'Tessera' });
    expect(card).toHaveTextContent('Mario Rossi');
    expect(card).toHaveTextContent('17/05/1990');
    expect(card).toHaveTextContent('ABCDEF1234');
    expect(card).not.toHaveTextContent('mario@example.com');
    expect(card).not.toHaveTextContent('13/12/2027');
    expect(card).toHaveClass('h-[54mm]', 'w-[85.6mm]', 'card-print');
    expect(card.querySelector('svg, img')).toBeNull();
    expect(within(card).queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stampa' })).toBeEnabled();
    // Nessuno stile in linea né immagini data: (compatibile con una CSP default-src 'self').
    expect(document.querySelector('style')).toBeNull();
    expect(document.body.querySelector('[style]')).toBeNull();
    expect(document.querySelector('[src^="data:"]')).toBeNull();
  });

  it("il foglio di stile stampa la tessera in 85,6 × 54 mm senza margini e lo sfondo crema non si stampa", () => {
    const css = readFileSync(resolve(import.meta.dirname, '../../index.css'), 'utf8');
    expect(css).toMatch(/@page card\s*\{[^}]*size:\s*85\.6mm 54mm/);
    expect(css).toMatch(/@page card\s*\{[^}]*margin:\s*0/);
    expect(css).toMatch(/\.card-print\s*\{[^}]*page:\s*card/);
    expect(css).toMatch(/@media print\s*\{[\s\S]*body\s*\{[^}]*background-color:\s*#fff/);
  });

  it('senza una tessera valida non c\'è niente da stampare', async () => {
    staffApi({ [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer({ card: null }) } });
    renderApp(`/gestionale/tessera/${CUSTOMER_ID}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Questo cliente non ha una tessera da stampare.');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });
});

const inactiveCalcio = { ...INFO, courts: INFO.courts.map((c) => (c.courtId === CALCIO_ID ? { ...c, active: false } : c)) };

describe('gestionale: evento speciale', () => {
  async function fillCommon(user: ReturnType<typeof renderApp>['user']) {
    await screen.findByRole('heading', { name: 'Evento speciale', level: 2 });
    await user.selectOptions(await screen.findByLabelText('Campo'), TENNIS_ID);
    await user.click(screen.getByRole('button', { name: /20 ott/ }));
    await user.selectOptions(screen.getByLabelText('Ora di inizio'), rome(TOMORROW, '09:00'));
  }

  it('prenota fasce consecutive con un\'etichetta, dopo la conferma', async () => {
    const calls = staffApi({ 'POST /api/staff/bookings/special': { status: 201, body: { id: 'sp1' } } });
    const { user } = renderApp('/gestionale/evento-speciale');
    await fillCommon(user);
    const count = screen.getByLabelText('Numero di fasce di fila');
    await user.clear(count);
    await user.type(count, '3');
    expect(screen.getByText('Finisce alle 12:00.')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Un nome libero (torneo, scuola…)' }));
    await user.type(screen.getByLabelText('Nome dell\'evento'), 'Torneo di tennis');
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));

    const dialog = await screen.findByRole('dialog', { name: 'Confermi l\'evento speciale?' });
    expect(dialog).toHaveTextContent('Tennis 1');
    expect(dialog).toHaveTextContent('09:00–12:00');
    expect(dialog).toHaveTextContent('3 fasce');
    expect(dialog).toHaveTextContent('Torneo di tennis');
    expect(dialog).toHaveTextContent(/Prezzo di listino: 36,00/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));
    expect(await screen.findByText('Evento speciale prenotato.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      courtId: TENNIS_ID, startsAt: rome(TOMORROW, '09:00'), slotCount: 3, label: 'Torneo di tennis',
    });
    // Il modulo riparte pulito.
    expect(screen.getByLabelText('Numero di fasce di fila')).toHaveValue(1);
  });

  it('prenota per un cliente cercato, con prezzo diverso solo se c\'è una nota', async () => {
    const calls = staffApi({
      'GET /api/staff/customers?q=rossi': {
        body: [{ customerId: CUSTOMER_ID, firstName: 'Mario', lastName: 'Rossi', email: 'm@example.com', cardNumber: 'ABCDEF1234', cardStatus: 'active', status: 'active' }],
      },
      'POST /api/staff/bookings/special': { status: 201, body: { id: 'sp1' } },
    });
    const { user } = renderApp('/gestionale/evento-speciale');
    await fillCommon(user);

    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    expect(await screen.findByText('Completa i campi segnati.')).toBeInTheDocument();
    expect(screen.getByText('Scegli un cliente.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Nome, email o numero tessera'), 'rossi');
    await user.click(screen.getByRole('button', { name: 'Cerca' }));
    await user.click(await screen.findByRole('button', { name: 'Scegli: Mario Rossi' }));
    expect(screen.getByText('Cliente scelto: Mario Rossi')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Voglio un prezzo diverso' }));
    await user.type(screen.getByLabelText('Prezzo in euro'), '10,50');
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    expect(screen.getByLabelText('Perché questo prezzo?')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Perché questo prezzo?'), 'Amico del gestore');
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confermi l\'evento speciale?' });
    expect(dialog).toHaveTextContent('Mario Rossi');
    expect(dialog).toHaveTextContent(/10,50.*Amico del gestore/);
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    await screen.findByText('Evento speciale prenotato.');
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      courtId: TENNIS_ID, startsAt: rome(TOMORROW, '09:00'), slotCount: 1, customerId: CUSTOMER_ID, priceCents: 1050, priceNote: 'Amico del gestore',
    });
  });

  describe('oltre i giorni del calendario', () => {
    const FAR_DAY = '2026-11-18';
    /** A novembre Roma è UTC+1 (dal 25 ottobre). */
    const farStart = (time: string) => new Date(`${FAR_DAY}T${time}:00+01:00`).toISOString();

    it('permette di scegliere una data lontana (30 giorni) e propone le ore dell’orario di apertura', async () => {
      const calls = staffApi({ 'POST /api/staff/bookings/special': { status: 201, body: { id: 'sp1' } } });
      const { user } = renderApp('/gestionale/evento-speciale');
      await user.selectOptions(await screen.findByLabelText('Campo'), TENNIS_ID);
      const start = screen.getByLabelText('Ora di inizio');
      expect(within(start).getAllByRole('option').map((o) => o.textContent)).toEqual(["Scegli l'ora", '12:00']);

      const other = screen.getByLabelText('Un altro giorno');
      await user.clear(other);
      await user.type(other, FAR_DAY);
      const options = within(start).getAllByRole('option');
      expect(options.map((o) => o.textContent)).toEqual(["Scegli l'ora", ...Array.from({ length: 13 }, (_, i) => `${String(9 + i).padStart(2, '0')}:00`)]);

      await user.selectOptions(start, farStart('09:00'));
      await user.click(screen.getByRole('radio', { name: 'Un nome libero (torneo, scuola…)' }));
      await user.type(screen.getByLabelText("Nome dell'evento"), 'Torneo di primavera');
      await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
      const dialog = await screen.findByRole('dialog', { name: "Confermi l'evento speciale?" });
      expect(dialog).toHaveTextContent('09:00–10:00');
      await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));
      await screen.findByText('Evento speciale prenotato.');
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        courtId: TENNIS_ID, startsAt: farStart('09:00'), slotCount: 1, label: 'Torneo di primavera',
      });
    });

    it('usa la durata della fascia del campo scelto', async () => {
      staffApi();
      const { user } = renderApp('/gestionale/evento-speciale');
      await user.selectOptions(await screen.findByLabelText('Campo'), CALCIO_ID);
      const other = screen.getByLabelText('Un altro giorno');
      await user.clear(other);
      await user.type(other, FAR_DAY);
      const labels = within(screen.getByLabelText('Ora di inizio')).getAllByRole('option').map((o) => o.textContent);
      expect(labels.slice(0, 4)).toEqual(["Scegli l'ora", '09:00', '10:30', '12:00']);
      expect(labels.at(-1)).toBe('19:30');
    });

    it('se il server rifiuta (campo già occupato) lo dice con parole semplici e non prenota', async () => {
      staffApi({ 'POST /api/staff/bookings/special': { status: 409, body: { error: { code: 'SLOT_TAKEN' } } } });
      const { user } = renderApp('/gestionale/evento-speciale');
      await user.selectOptions(await screen.findByLabelText('Campo'), TENNIS_ID);
      const other = screen.getByLabelText('Un altro giorno');
      await user.clear(other);
      await user.type(other, FAR_DAY);
      await user.selectOptions(screen.getByLabelText('Ora di inizio'), farStart('10:00'));
      await user.click(screen.getByRole('radio', { name: 'Un nome libero (torneo, scuola…)' }));
      await user.type(screen.getByLabelText("Nome dell'evento"), 'Torneo');
      await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
      const dialog = await screen.findByRole('dialog', { name: "Confermi l'evento speciale?" });
      await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Questo orario è già occupato o non è più libero.');
      expect(screen.queryByText('Evento speciale prenotato.')).not.toBeInTheDocument();
    });

    it('un giorno già passato non offre ore', async () => {
      staffApi();
      const { user } = renderApp('/gestionale/evento-speciale');
      await user.selectOptions(await screen.findByLabelText('Campo'), TENNIS_ID);
      const other = screen.getByLabelText('Un altro giorno');
      await user.clear(other);
      await user.type(other, '2026-10-01');
      expect(within(screen.getByLabelText('Ora di inizio')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Nessuna fascia libera in questo giorno']);
    });
  });

  it('cercare un cliente non invia il modulo: nessun errore di campi mancanti', async () => {
    staffApi({
      'GET /api/staff/customers?q=rossi': {
        body: [{ customerId: CUSTOMER_ID, firstName: 'Mario', lastName: 'Rossi', email: 'm@example.com', cardNumber: 'ABCDEF1234', cardStatus: 'active', status: 'active' }],
      },
    });
    const { user } = renderApp('/gestionale/evento-speciale');
    await screen.findByRole('heading', { name: 'Evento speciale', level: 2 });
    const field = await screen.findByLabelText('Nome, email o numero tessera');
    await user.type(field, 'rossi');
    await user.click(screen.getByRole('button', { name: 'Cerca' }));
    expect(await screen.findByRole('button', { name: 'Scegli: Mario Rossi' })).toBeInTheDocument();
    expect(screen.queryByText('Completa i campi segnati.')).not.toBeInTheDocument();

    // Anche Invio nel campo di ricerca cerca soltanto.
    await user.clear(field);
    await user.type(field, 'rossi{Enter}');
    expect(screen.queryByText('Completa i campi segnati.')).not.toBeInTheDocument();
    expect(screen.getByRole('search')).toBeInTheDocument();
  });

  it("nell'elenco dei campi non compaiono quelli non attivi", async () => {
    staffApi({ 'GET /api/public/info': { body: inactiveCalcio } });
    renderApp('/gestionale/evento-speciale');
    const select = await screen.findByLabelText('Campo');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Tennis 1']);
  });

  it('offre solo le ore libere del campo scelto', async () => {
    staffApi();
    const { user } = renderApp('/gestionale/evento-speciale');
    await user.selectOptions(await screen.findByLabelText('Campo'), CALCIO_ID);
    const start = screen.getByLabelText('Ora di inizio');
    expect(within(start).getAllByRole('option').map((o) => o.textContent)).toEqual(['Scegli l\'ora', '10:30']);
  });
});

describe('gestionale: chiudi campo', () => {
  async function fill(user: ReturnType<typeof renderApp>['user'], to = '12:00') {
    await user.selectOptions(await screen.findByLabelText('Campo'), TENNIS_ID);
    await user.clear(screen.getByLabelText('Giorno'));
    await user.type(screen.getByLabelText('Giorno'), '2026-10-20');
    await user.type(screen.getByLabelText('Dalle ore'), '10:00');
    await user.type(screen.getByLabelText('Alle ore'), to);
    await user.type(screen.getByLabelText('Motivo'), 'Manutenzione del fondo');
  }

  function cancelledBooking(id: string, overrides: Record<string, unknown> = {}) {
    return {
      body: {
        booking: {
          id, courtId: TENNIS_ID, customerId: CUSTOMER_ID, label: null, kind: 'standard', startsAt: rome(TOMORROW, '10:00'), endsAt: rome(TOMORROW, '11:00'),
          state: 'closure_cancelled', paymentState: 'due', priceCents: 1200, priceNote: null, ...overrides,
        },
        payments: [],
      },
    };
  }

  it('avvisa che le prenotazioni coinvolte verranno annullate e poi mostra quante lo sono state', async () => {
    const calls = staffApi({
      'POST /api/staff/closures': { status: 201, body: { closureId: 'cl1', cancelledBookingIds: ['b1', 'b2'], refundsDue: ['b1'] } },
      'GET /api/staff/bookings/b1': cancelledBooking('b1', { paymentState: 'paid' }),
      'GET /api/staff/bookings/b2': cancelledBooking('b2', { customerId: null, label: 'Torneo sociale', startsAt: rome(TOMORROW, '11:00'), endsAt: rome(TOMORROW, '12:00') }),
      [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer() },
    });
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi chiudere il campo?' });
    expect(dialog).toHaveTextContent('le prenotazioni coinvolte verranno annullate');
    expect(dialog).toHaveTextContent('I clienti non ricevono avvisi: avvisali tu.');
    expect(dialog).toHaveTextContent('Tennis 1');
    expect(dialog).toHaveTextContent('10:00–12:00');
    expect(dialog).toHaveTextContent('Manutenzione del fondo');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Sì, chiudi il campo' }));
    expect(await screen.findByText('Campo chiuso. Prenotazioni annullate: 2. Rimborsi da fare: 1.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vai ai rimborsi' })).toHaveAttribute('href', '/gestionale/rimborsi');
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      courtId: TENNIS_ID, startsAt: rome(TOMORROW, '10:00'), endsAt: rome(TOMORROW, '12:00'), reason: 'Manutenzione del fondo',
    });

    // Dopo la chiusura: chi avvisare, con orario, campo, nome e collegamento alla scheda.
    expect(screen.getByText('I clienti non ricevono avvisi: avvisali tu.')).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Prenotazioni annullate' });
    const items = await within(list).findAllByRole('listitem');
    expect(items).toHaveLength(2);
    const [first, second] = items;
    expect(first).toHaveTextContent('10:00–11:00');
    expect(first).toHaveTextContent('Tennis 1');
    expect(await within(first as HTMLElement).findByRole('link', { name: 'Mario Rossi' })).toHaveAttribute('href', `/gestionale/clienti/${CUSTOMER_ID}`);
    expect(first).toHaveTextContent('Già pagata: da rimborsare');
    expect(second).toHaveTextContent('11:00–12:00');
    expect(second).toHaveTextContent('Torneo sociale');
    expect(second).not.toHaveTextContent('da rimborsare');
    expect(within(second as HTMLElement).queryByRole('link')).not.toBeInTheDocument();
  });

  it('se nessuna prenotazione è stata annullata lo dice', async () => {
    staffApi({ 'POST /api/staff/closures': { status: 201, body: { closureId: 'cl1', cancelledBookingIds: [], refundsDue: [] } } });
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Vuoi chiudere il campo?' })).getByRole('button', { name: 'Sì, chiudi il campo' }));
    expect(await screen.findByText('Nessuna prenotazione annullata.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Prenotazioni annullate' })).not.toBeInTheDocument();
  });

  it("nell'elenco dei campi non compaiono quelli non attivi", async () => {
    staffApi({ 'GET /api/public/info': { body: inactiveCalcio } });
    renderApp('/gestionale/chiudi-campo');
    const select = await screen.findByLabelText('Campo');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Tennis 1']);
  });

  it('non accetta una fine che non segue l\'inizio e non chiede conferma', async () => {
    const calls = staffApi();
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user, '09:00');
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    expect(await screen.findByText('L\'ora di fine deve essere dopo quella di inizio.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('segnala i campi mancanti', async () => {
    staffApi();
    const { user } = renderApp('/gestionale/chiudi-campo');
    await user.click(await screen.findByRole('button', { name: 'Controlla e conferma' }));
    expect(screen.getByLabelText('Dalle ore')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Motivo')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('gestionale: non pagate', () => {
  it('elenca le prenotazioni da incassare e le incassa dopo la conferma', async () => {
    const calls = staffApi({
      'GET /api/staff/unpaid': {
        body: [
          {
            bookingId: 'b7', courtName: 'Tennis 1', startsAt: rome(TODAY, '10:00'), state: 'active', paymentState: 'unpaid_strike', priceCents: 1200,
            customerId: CUSTOMER_ID, customerName: 'Mario Rossi', label: null,
          },
        ],
      },
      'POST /api/staff/bookings/b7/payments': { status: 201, body: { paymentId: 'p7', strikesCleared: 0 } },
    });
    const { user } = renderApp('/gestionale/non-pagate');
    const list = await screen.findByRole('list', { name: 'Prenotazioni non pagate' });
    const item = within(list).getByRole('listitem');
    expect(item).toHaveTextContent('Mario Rossi');
    expect(item).toHaveTextContent('Non pagata');

    await user.click(within(item).getByRole('button', { name: /^Incassa/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi incassare questa prenotazione?' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Sì, incassa' }));
    expect(await screen.findByText('Incasso registrato.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/staff/bookings/b7/payments')).toBe(true);
  });

  it('«Avvisa» solo per l\'admin e solo sulle righe con un cliente; mostra la data dell\'ultimo avviso', async () => {
    const entry = {
      bookingId: 'b7', courtName: 'Tennis 1', startsAt: rome(TODAY, '10:00'), state: 'active', paymentState: 'unpaid_strike', priceCents: 1200,
      customerId: CUSTOMER_ID, customerName: 'Mario Rossi', label: null, remindedAt: rome(TODAY, '08:15'),
    };
    const label = { ...entry, bookingId: 'b8', customerId: null, customerName: null, label: 'Torneo', remindedAt: null };
    const calls = staffApi({
      'GET /api/auth/me': meAs('admin'),
      'GET /api/staff/unpaid': { body: [entry, label] },
      [`POST /api/staff/customers/${CUSTOMER_ID}/payment-reminder`]: { body: { remindedAt: rome(TODAY, '09:45') } },
    });
    const { user } = renderApp('/gestionale/non-pagate');
    const items = within(await screen.findByRole('list', { name: 'Prenotazioni non pagate' })).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Avvisato il 19/10/2026 alle 08:15');
    expect(within(items[1] as HTMLElement).queryByRole('button', { name: /^Avvisa/ })).not.toBeInTheDocument();
    await user.click(within(items[0] as HTMLElement).getByRole('button', { name: /^Avvisa/ }));
    expect(await screen.findByText('Avvisato il 19/10/2026 alle 09:45')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/payment-reminder'))).toBe(true);
  });

  it('«Avvisa» solo sulle righe che sono già debito aperto, non sulle fasce finite ancora da elaborare', async () => {
    const base = {
      courtName: 'Tennis 1', startsAt: rome(TODAY, '10:00'), priceCents: 1200,
      customerId: CUSTOMER_ID, customerName: 'Mario Rossi', label: null, remindedAt: null,
    };
    staffApi({
      'GET /api/auth/me': meAs('admin'),
      'GET /api/staff/unpaid': { body: [
        { ...base, bookingId: 'b1', state: 'active', paymentState: 'due' },
        { ...base, bookingId: 'b2', state: 'late_cancelled', paymentState: 'due' },
      ] },
    });
    renderApp('/gestionale/non-pagate');
    const [ended, late] = within(await screen.findByRole('list', { name: 'Prenotazioni non pagate' })).getAllByRole('listitem');
    expect(within(ended as HTMLElement).getByRole('button', { name: /^Incassa/ })).toBeInTheDocument();
    expect(within(ended as HTMLElement).queryByRole('button', { name: /^Avvisa/ })).not.toBeInTheDocument();
    expect(within(late as HTMLElement).getByRole('button', { name: /^Avvisa/ })).toBeInTheDocument();
  });

  it('dice a parole quando non c\'è nulla da incassare', async () => {
    staffApi({ 'GET /api/staff/unpaid': { body: [] } });
    renderApp('/gestionale/non-pagate');
    expect(await screen.findByText('Non c\'è nulla da incassare.')).toBeInTheDocument();
  });
});

describe('gestionale: rimborsi', () => {
  it('elenca i rimborsi da fare e registra «Rimborsato» dopo la conferma', async () => {
    const calls = staffApi({
      'GET /api/staff/refunds': { body: [
        { bookingId: 'b5', customerId: CUSTOMER_ID, priceCents: 1200, startsAt: rome(TODAY, '10:00'), cancelReason: 'closure' },
        { bookingId: 'b6', customerId: CUSTOMER_ID, priceCents: 1800, startsAt: rome(TODAY, '18:00'), cancelReason: 'admin_cancelled' },
      ] },
      'POST /api/staff/bookings/b5/refund': { status: 201, body: { refundId: 'r1' } },
    });
    const { user } = renderApp('/gestionale/rimborsi');
    const list = await screen.findByRole('list', { name: 'Rimborsi da fare' });
    const [closure, extraordinary] = within(list).getAllByRole('listitem');
    expect(closure).toHaveTextContent('Da restituire: 12,00');
    expect(closure).toHaveTextContent('Annullata per chiusura');
    expect(extraordinary).toHaveTextContent('Cancellazione straordinaria dell\'ASD');
    expect(extraordinary).not.toHaveTextContent('chiusura');

    await user.click(within(closure as HTMLElement).getByRole('button', { name: /^Rimborsato/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Hai restituito i contanti?' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Sì, rimborsato' }));
    expect(await screen.findByText('Rimborso registrato.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/staff/bookings/b5/refund')).toBe(true);
  });

  it('senza rimborsi lo dice a parole', async () => {
    staffApi({ 'GET /api/staff/refunds': { body: [] } });
    renderApp('/gestionale/rimborsi');
    expect(await screen.findByText('Non ci sono rimborsi da fare.')).toBeInTheDocument();
  });
});

describe('gestionale: accesso', () => {
  it('la tessera stampabile resta riservata al personale', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': meAs('customer'), 'GET /api/me/bookings?scope=upcoming': { body: [] }, 'GET /api/me/bookings?scope=past': { body: [] } });
    const { router } = renderApp(`/gestionale/tessera/${CUSTOMER_ID}`);
    await screen.findByRole('heading', { name: 'Le mie prenotazioni' });
    expect(router.state.location.pathname).toBe('/area');
  });
});

describe('testi sul documento', () => {
  it('nessun testo chiede di verificare o portare un documento', () => {
    const locales = import.meta.glob('../../i18n/locales/*/*.json', { eager: true, query: '?raw', import: 'default' });
    expect(Object.keys(locales).length).toBeGreaterThanOrEqual(5);
    for (const [path, text] of Object.entries(locales)) {
      expect(text, path).not.toMatch(/document|identit|ausweis|pièce d/i);
    }
  });
});
