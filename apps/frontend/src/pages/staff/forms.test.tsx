import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { cardQrDataUrl } from '../../lib/qr';
import { AVAILABILITY, CALCIO_ID, INFO, rome, TENNIS_ID, TODAY, TOMORROW } from '../../test/fixtures';
import { meAs, mockApi, renderApp } from '../../test/render';
import { CUSTOMER_ID, staffCustomer } from '../../test/staffFixtures';

function staffApi(extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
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
        body: { customerId: CUSTOMER_ID, cardNumber: 'ABCDEF1234', temporaryPassword: 'Tmp-Pass-4821' },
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
  it('contiene nome, numero e un QR del solo numero, nel formato ID-1', async () => {
    staffApi({ [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer() } });
    renderApp(`/gestionale/tessera/${CUSTOMER_ID}`);

    const card = await screen.findByRole('article', { name: 'Tessera' });
    expect(card).toHaveTextContent('Mario Rossi');
    expect(card).toHaveTextContent('ABCDEF1234');
    expect(card).toHaveClass('h-[54mm]', 'w-[85.6mm]');

    const qr = await within(card).findByRole('img', { name: 'Codice QR della tessera ABCDEF1234' });
    const src = qr.getAttribute('src');
    expect(src).toMatch(/^data:image\/png;base64,/);
    // Il QR è esattamente quello del numero tessera, non del nome né di altro.
    expect(src).toBe(await cardQrDataUrl('ABCDEF1234'));
    expect(src).not.toBe(await cardQrDataUrl('Mario Rossi'));
    expect(src).not.toBe(await cardQrDataUrl('ABCDEF1235'));

    expect(document.querySelector('style')?.textContent).toContain('size: 85.6mm 54mm');
    expect(screen.getByRole('button', { name: 'Stampa' })).toBeEnabled();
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

  it('avvisa che le prenotazioni coinvolte verranno annullate e poi mostra quante lo sono state', async () => {
    const calls = staffApi({
      'POST /api/staff/closures': { status: 201, body: { closureId: 'cl1', cancelledBookingIds: ['b1', 'b2'], refundsDue: ['b1'] } },
    });
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi chiudere il campo?' });
    expect(dialog).toHaveTextContent('le prenotazioni coinvolte verranno annullate');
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

  it('dice a parole quando non c\'è nulla da incassare', async () => {
    staffApi({ 'GET /api/staff/unpaid': { body: [] } });
    renderApp('/gestionale/non-pagate');
    expect(await screen.findByText('Non c\'è nulla da incassare.')).toBeInTheDocument();
  });
});

describe('gestionale: rimborsi', () => {
  it('elenca i rimborsi da fare e registra «Rimborsato» dopo la conferma', async () => {
    const calls = staffApi({
      'GET /api/staff/refunds': { body: [{ bookingId: 'b5', customerId: CUSTOMER_ID, priceCents: 1200, startsAt: rome(TODAY, '10:00') }] },
      'POST /api/staff/bookings/b5/refund': { status: 201, body: { refundId: 'r1' } },
    });
    const { user } = renderApp('/gestionale/rimborsi');
    const list = await screen.findByRole('list', { name: 'Rimborsi da fare' });
    expect(within(list).getByRole('listitem')).toHaveTextContent('Da restituire: 12,00');

    await user.click(within(list).getByRole('button', { name: /^Rimborsato/ }));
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
    mockApi({ 'GET /api/auth/me': meAs('customer'), 'GET /api/me/bookings?scope=upcoming': { body: [] }, 'GET /api/me/bookings?scope=past': { body: [] } });
    const { router } = renderApp(`/gestionale/tessera/${CUSTOMER_ID}`);
    await screen.findByRole('heading', { name: 'Le mie prenotazioni' });
    expect(router.state.location.pathname).toBe('/area');
  });
});
