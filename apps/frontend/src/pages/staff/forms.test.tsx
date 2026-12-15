import { FEATURES } from '@palle/shared';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, screen, within } from '@testing-library/react';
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

  it('se subentra un cliente nuovo, campo e ora liberati arrivano dalla ricerca fino alla sua scheda', async () => {
    staffApi({
      'POST /api/staff/customers': {
        status: 201,
        body: { customerId: CUSTOMER_ID, cardNumber: 'ABCDEF1234', cardValidUntil: '2027-12-13', temporaryPassword: 'Tmp-Pass-4821' },
      },
    });
    const handover = `?campo=${TENNIS_ID}&dalle=${encodeURIComponent(rome(TODAY, '12:00'))}`;
    const { user } = renderApp(`/gestionale/cerca${handover}`);
    await user.click(await screen.findByRole('link', { name: '+ Nuovo cliente' }));
    await user.type(await screen.findByLabelText('Nome'), 'Anna');
    await user.type(screen.getByLabelText('Cognome'), 'Verdi');
    await user.type(screen.getByLabelText('Data di nascita'), '1985-03-02');
    await user.type(screen.getByLabelText('Email'), 'anna@example.com');
    await user.type(screen.getByLabelText('Telefono'), '3331234567');
    await user.click(screen.getByRole('button', { name: 'Crea il cliente' }));

    const link = await screen.findByRole('link', { name: 'Apri la scheda' });
    expect(link).toHaveAttribute('href', `/gestionale/clienti/${CUSTOMER_ID}${handover}`);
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

describe('gestionale: prenotazione per un evento (durata libera, M1)', () => {
  const ROSSI = { customerId: CUSTOMER_ID, firstName: 'Mario', lastName: 'Rossi', email: 'm@example.com', cardNumber: 'ABCDEF1234', cardStatus: 'active', status: 'active' };

  async function open(extra: Parameters<typeof mockApi>[0] = {}, features = featuresOn()) {
    const calls = staffApi({ 'GET /api/public/features': features, ...extra });
    const view = renderApp('/gestionale/evento-speciale');
    await screen.findByRole('heading', { name: 'Prenotazione per un evento', level: 1 });
    await view.user.click(await screen.findByRole('radio', { name: 'martedì 20 ottobre' }));
    return { calls, ...view };
  }

  it('crea un evento su un campo con inizio e fine a un quarto d\'ora e il prezzo proposto in proporzione', async () => {
    const { calls, user } = await open({ 'POST /api/staff/bookings/special': { status: 201, body: { id: 'sp1' } } });
    expect(screen.getByRole('button', { name: /^Tennis 1/, pressed: true })).toBeInTheDocument();
    // Si apre sull'apertura (09:00) con la durata standard; la fine si sposta di un quarto d'ora alla volta fino alle 12.
    for (let i = 0; i < 8; i += 1) await user.click(screen.getByRole('button', { name: 'Fine: Un quarto d\'ora dopo' }));
    expect(screen.getByText('3 ore')).toBeInTheDocument();
    expect(screen.getByText(/proposto 36/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Nome dell\'evento'), 'Torneo di tennis');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Crea prenotazione' }));

    expect(await screen.findByText('Prenotazione creata: Tennis 1, martedì 20 ottobre, 09:00–12:00.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      courtId: TENNIS_ID, startsAt: rome(TOMORROW, '09:00'), endsAt: rome(TOMORROW, '12:00'), label: 'Torneo di tennis',
    });
  });

  it('senza nome non crea nulla; un prezzo diverso da quello proposto vuole la nota', async () => {
    const { calls, user } = await open({ 'POST /api/staff/bookings/special': { status: 201, body: { id: 'sp1' } } });
    await user.click(screen.getByRole('button', { name: 'Crea prenotazione' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Scrivi il nome dell\'evento.');
    await user.type(screen.getByLabelText('Nome dell\'evento'), 'Manutenzione');
    const price = screen.getByLabelText('Prezzo');
    await user.clear(price);
    await user.type(price, '10,50');
    await user.click(screen.getByRole('button', { name: 'Crea prenotazione' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Con un prezzo diverso da quello proposto la nota è obbligatoria.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.type(screen.getByLabelText(/Nota sul prezzo/), 'Lavori interni');
    await user.click(screen.getByRole('button', { name: 'Crea prenotazione' }));
    await screen.findByText(/Prenotazione creata/);
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      courtId: TENNIS_ID, startsAt: rome(TOMORROW, '09:00'), endsAt: rome(TOMORROW, '10:00'), label: 'Manutenzione', priceCents: 1050, priceNote: 'Lavori interni',
    });
  });

  it('cambiando campo il prezzo proposto segue la sua tariffa', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /^Calcio 1/ }));
    expect(screen.getByText(/proposto 60/)).toBeInTheDocument();
    expect(screen.getByText('90 minuti')).toBeInTheDocument();
  });

  it('con la funzione accesa si intesta a un cliente cercato, con il nome dell\'evento facoltativo', async () => {
    const { calls, user } = await open(
      { 'GET /api/staff/customers?q=rossi': { body: [ROSSI] }, 'POST /api/staff/bookings/special': { status: 201, body: { id: 'sp1' } } },
      featuresOn(...FEATURES),
    );
    await user.click(screen.getByRole('radio', { name: 'Cliente' }));
    await user.click(screen.getByRole('button', { name: 'Crea prenotazione' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Scegli il cliente.');
    await user.type(screen.getByLabelText('Nome, email o numero tessera'), 'rossi');
    await user.click(screen.getByRole('button', { name: 'Cerca' }));
    await user.click(await screen.findByRole('button', { name: 'Scegli: Mario Rossi' }));
    await user.click(screen.getByRole('button', { name: 'Crea prenotazione' }));
    await screen.findByText(/Prenotazione creata/);
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      courtId: TENNIS_ID, startsAt: rome(TOMORROW, '09:00'), endsAt: rome(TOMORROW, '10:00'), customerId: CUSTOMER_ID,
    });
  });

  it('cercare un cliente (pulsante «Cerca» o Invio) cerca soltanto: non crea e non segnala campi mancanti', async () => {
    const { calls, user } = await open({ 'GET /api/staff/customers?q=rossi': { body: [ROSSI] } }, featuresOn(...FEATURES));
    await user.click(screen.getByRole('radio', { name: 'Cliente' }));
    const field = screen.getByLabelText('Nome, email o numero tessera');
    await user.type(field, 'rossi');
    await user.click(screen.getByRole('button', { name: 'Cerca' }));
    expect(await screen.findByRole('button', { name: 'Scegli: Mario Rossi' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.clear(field);
    await user.type(field, 'rossi{Enter}');
    expect(await screen.findByRole('button', { name: 'Scegli: Mario Rossi' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it("tra i campi non compaiono quelli non attivi", async () => {
    await open({ 'GET /api/public/info': { body: inactiveCalcio } });
    expect(screen.getByRole('button', { name: /^Tennis 1/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Calcio 1/ })).not.toBeInTheDocument();
  });

  it('senza la funzione «cliente» non c\'è la scelta: solo il nome dell\'evento', async () => {
    await open();
    expect(screen.queryByRole('radio', { name: 'Cliente' })).not.toBeInTheDocument();
  });

  it('accetta un giorno oltre il calendario e, se il server rifiuta, lo dice con parole semplici', async () => {
    const { calls, user } = await open({ 'POST /api/staff/bookings/special': { status: 409, body: { error: { code: 'SLOT_TAKEN' } } } });
    fireEvent.change(screen.getByLabelText('Altro giorno'), { target: { value: '2026-11-18' } });
    await user.type(screen.getByLabelText('Nome dell\'evento'), 'Scuola');
    await user.click(screen.getByRole('button', { name: 'Crea prenotazione' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Questo orario è già occupato o non è più libero.');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ startsAt: new Date('2026-11-18T09:00:00+01:00').toISOString() });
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
    await user.click(within(dialog).getByRole('button', { name: /^Incassato/ }));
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

  it('un rimborso nato dalla cancellazione dell\'account lo dice, non «chiusura»', async () => {
    staffApi({
      'GET /api/staff/refunds': { body: [
        { bookingId: 'b7', customerId: CUSTOMER_ID, priceCents: 1800, startsAt: rome(TODAY, '18:00'), cancelReason: 'account_deleted' },
      ] },
    });
    renderApp('/gestionale/rimborsi');
    const list = await screen.findByRole('list', { name: 'Rimborsi da fare' });
    const [row] = within(list).getAllByRole('listitem');
    expect(row).toHaveTextContent('Account cancellato dal cliente');
    expect(row).not.toHaveTextContent('chiusura');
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
    await screen.findByRole('heading', { name: 'Campi liberi oggi' });
    expect(router.state.location.pathname).toBe('/');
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
