import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { screen, within } from '@testing-library/react';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, CALCIO_ID, INFO, rome, TENNIS_ID, TODAY, TOMORROW } from '../../test/fixtures';
import { meAs, mockApi, renderApp } from '../../test/render';
import { CUSTOMER_ID, staffCustomer } from '../../test/staffFixtures';

const OTHER_CUSTOMER_ID = '44444444-4444-4444-8444-444444444444';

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

/** Moduli scuri del QR di un testo, come insieme di «colonna,riga», calcolati direttamente dalla libreria. */
function darkModules(text: string): Set<string> {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const dark = new Set<string>();
  for (let row = 0; row < modules.size; row += 1) {
    for (let col = 0; col < modules.size; col += 1) {
      if (modules.get(row, col)) dark.add(`${col},${row}`);
    }
  }
  return dark;
}

/** Moduli scuri letti dal disegno SVG renderizzato (un quadrato 1×1 per modulo, nel percorso). */
function renderedModules(svg: Element): Set<string> {
  const d = svg.querySelector('path')?.getAttribute('d') ?? '';
  return new Set([...d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map((m) => `${m[1] ?? ''},${m[2] ?? ''}`));
}

describe('gestionale: tessera stampabile', () => {
  it('contiene nome, numero e un QR del solo numero, nel formato ID-1', async () => {
    staffApi({ [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer() } });
    renderApp(`/gestionale/tessera/${CUSTOMER_ID}`);

    const card = await screen.findByRole('article', { name: 'Tessera' });
    expect(card).toHaveTextContent('Mario Rossi');
    expect(card).toHaveTextContent('ABCDEF1234');
    expect(card).toHaveClass('h-[54mm]', 'w-[85.6mm]');

    const qr = await within(card).findByRole('img', { name: 'Codice QR della tessera ABCDEF1234' });
    expect(qr.tagName.toLowerCase()).toBe('svg');
    // Il QR è esattamente quello del numero tessera, non del nome né di altro.
    const rendered = renderedModules(qr);
    expect(rendered.size).toBeGreaterThan(50);
    expect(rendered).toEqual(darkModules('ABCDEF1234'));
    expect(rendered).not.toEqual(darkModules('Mario Rossi'));
    expect(rendered).not.toEqual(darkModules('ABCDEF1235'));

    expect(screen.getByRole('button', { name: 'Stampa' })).toBeEnabled();
  });

  it("non usa stili in linea né immagini data: (compatibile con una CSP default-src 'self')", async () => {
    staffApi({ [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer() } });
    renderApp(`/gestionale/tessera/${CUSTOMER_ID}`);
    const card = await screen.findByRole('article', { name: 'Tessera' });
    await within(card).findByRole('img', { name: 'Codice QR della tessera ABCDEF1234' });

    expect(document.querySelector('style')).toBeNull();
    expect(document.body.querySelector('[style]')).toBeNull();
    expect(card.querySelector('img')).toBeNull();
    expect(document.querySelector('[src^="data:"]')).toBeNull();
    // Il formato di stampa vive nel foglio di stile dell'app, legato a questa classe.
    expect(card).toHaveClass('card-print');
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

describe("gestionale: vecchio indirizzo dell'evento speciale", () => {
  it("il vecchio indirizzo dell'evento speciale porta alla bacheca", async () => {
    staffApi();
    renderApp('/gestionale/evento-speciale');
    expect(await screen.findByRole('heading', { name: 'Campi liberi' })).toBeInTheDocument();
  });
});

describe('gestionale: chiudi campo', () => {
  /** Orari pubblici 08:00–23:00, così gli istanti dei test restano quelli attesi dal brief. */
  const OPEN_HOURS = { 'GET /api/public/info': { body: { ...INFO, hours: { open: '08:00', close: '23:00' } } } };

  async function fill(
    user: ReturnType<typeof renderApp>['user'],
    opts: { dayFrom?: string; dayTo?: string; hours?: { from: string; to: string } } = {},
  ) {
    const { dayFrom = '2026-10-20', dayTo = dayFrom, hours } = opts;
    await user.selectOptions(await screen.findByLabelText('Campo'), TENNIS_ID);
    await user.clear(screen.getByLabelText('Dal giorno'));
    await user.type(screen.getByLabelText('Dal giorno'), dayFrom);
    await user.clear(screen.getByLabelText('Al giorno'));
    await user.type(screen.getByLabelText('Al giorno'), dayTo);
    if (hours) {
      await user.click(screen.getByRole('checkbox', { name: /Giornate intere/ }));
      await user.type(screen.getByLabelText('Dalle ore (primo giorno)'), hours.from);
      await user.type(screen.getByLabelText('Alle ore (ultimo giorno)'), hours.to);
    }
    await user.type(screen.getByLabelText('Motivo'), 'Manutenzione del fondo');
  }

  function cancelledBooking(id: string, overrides: Record<string, unknown> = {}) {
    return {
      body: {
        booking: {
          id, courtId: TENNIS_ID, customerId: CUSTOMER_ID, startsAt: rome(TOMORROW, '10:00'), endsAt: rome(TOMORROW, '11:00'),
          state: 'closure_cancelled', paymentState: 'due', priceCents: 1200, priceNote: null, ...overrides,
        },
        payments: [],
      },
    };
  }

  it('avvisa che le prenotazioni coinvolte verranno annullate e poi mostra quante lo sono state', async () => {
    const calls = staffApi({
      ...OPEN_HOURS,
      'POST /api/staff/closures': { status: 201, body: { closureId: 'cl1', cancelledBookingIds: ['b1', 'b2'], refundsDue: ['b1'] } },
      'GET /api/staff/bookings/b1': cancelledBooking('b1', { paymentState: 'paid' }),
      'GET /api/staff/bookings/b2': cancelledBooking('b2', { customerId: OTHER_CUSTOMER_ID, startsAt: rome(TOMORROW, '11:00'), endsAt: rome(TOMORROW, '12:00') }),
      [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer() },
      [`GET /api/staff/customers/${OTHER_CUSTOMER_ID}`]: { body: staffCustomer({ customerId: OTHER_CUSTOMER_ID, firstName: 'Anna', lastName: 'Bianchi' }) },
    });
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user, { hours: { from: '10:00', to: '12:00' } });
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi chiudere il campo?' });
    expect(dialog).toHaveTextContent('le prenotazioni coinvolte verranno annullate');
    expect(dialog).toHaveTextContent('I clienti non ricevono avvisi: avvisali tu.');
    expect(dialog).toHaveTextContent('Tennis 1');
    expect(dialog).toHaveTextContent('10:00');
    expect(dialog).toHaveTextContent('12:00');
    expect(dialog).toHaveTextContent('Giorni: 1');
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
    expect(second).not.toHaveTextContent('da rimborsare');
    expect(within(second as HTMLElement).getByRole('link')).toHaveAttribute('href', `/gestionale/clienti/${OTHER_CUSTOMER_ID}`);
  });

  it('se nessuna prenotazione è stata annullata lo dice', async () => {
    staffApi({ ...OPEN_HOURS, 'POST /api/staff/closures': { status: 201, body: { closureId: 'cl1', cancelledBookingIds: [], refundsDue: [] } } });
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
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Tennis 1', 'Tennis 2']);
  });

  it("di default chiude giornate intere: dall'apertura del primo giorno alla chiusura dell'ultimo", async () => {
    const calls = staffApi({ ...OPEN_HOURS, 'POST /api/staff/closures': { status: 201, body: { closureId: 'cl1', cancelledBookingIds: [], refundsDue: [] } } });
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user, { dayFrom: '2026-10-21', dayTo: '2026-10-22' });
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi chiudere il campo?' });
    expect(dialog).toHaveTextContent('Giorni: 2');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, chiudi il campo' }));
    await screen.findByText('Nessuna prenotazione annullata.');
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      courtId: TENNIS_ID, startsAt: rome('2026-10-21', '08:00'), endsAt: rome('2026-10-22', '23:00'), reason: 'Manutenzione del fondo',
    });
  });

  it("a cavallo del cambio dell'ora", async () => {
    const calls = staffApi({ ...OPEN_HOURS, 'POST /api/staff/closures': { status: 201, body: { closureId: 'cl1', cancelledBookingIds: [], refundsDue: [] } } });
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user, { dayFrom: '2026-10-24', dayTo: '2026-10-26' });
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi chiudere il campo?' });
    expect(dialog).toHaveTextContent('Giorni: 3');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, chiudi il campo' }));
    await screen.findByText('Nessuna prenotazione annullata.');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      startsAt: '2026-10-24T06:00:00.000Z', endsAt: '2026-10-26T22:00:00.000Z',
    });
  });

  it("senza giornate intere usa le ore: dalle sul primo giorno, alle sull'ultimo", async () => {
    const calls = staffApi({ ...OPEN_HOURS, 'POST /api/staff/closures': { status: 201, body: { closureId: 'cl1', cancelledBookingIds: [], refundsDue: [] } } });
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user, { dayFrom: '2026-10-21', dayTo: '2026-10-23', hours: { from: '10:00', to: '12:00' } });
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi chiudere il campo?' });
    expect(dialog).toHaveTextContent('Giorni: 3');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, chiudi il campo' }));
    await screen.findByText('Nessuna prenotazione annullata.');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      startsAt: rome('2026-10-21', '10:00'), endsAt: rome('2026-10-23', '12:00'),
    });
  });

  it("l'ultimo giorno prima del primo è rifiutato senza conferma", async () => {
    const calls = staffApi(OPEN_HOURS);
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user, { dayFrom: '2026-10-22', dayTo: '2026-10-21' });
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    expect(await screen.findByText("L'ultimo giorno non può essere prima del primo.")).toBeInTheDocument();
    expect(screen.getByLabelText('Al giorno')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  async function setDayFrom(user: ReturnType<typeof renderApp>['user'], value: string) {
    await user.clear(screen.getByLabelText('Dal giorno'));
    await user.type(screen.getByLabelText('Dal giorno'), value);
  }

  it("l'ultimo giorno segue il primo anche quando questo viene corretto all'indietro", async () => {
    staffApi(OPEN_HOURS);
    const { user } = renderApp('/gestionale/chiudi-campo');
    await screen.findByLabelText('Campo');
    await setDayFrom(user, '2026-10-25');
    expect(screen.getByLabelText('Al giorno')).toHaveValue('2026-10-25');
    await setDayFrom(user, '2026-10-22');
    expect(screen.getByLabelText('Al giorno')).toHaveValue('2026-10-22');
  });

  it("l'ultimo giorno scelto a mano non viene più spostato dal primo", async () => {
    staffApi(OPEN_HOURS);
    const { user } = renderApp('/gestionale/chiudi-campo');
    await screen.findByLabelText('Campo');
    await setDayFrom(user, '2026-10-25');
    await user.clear(screen.getByLabelText('Al giorno'));
    await user.type(screen.getByLabelText('Al giorno'), '2026-10-28');
    await setDayFrom(user, '2026-10-23');
    expect(screen.getByLabelText('Al giorno')).toHaveValue('2026-10-28');
  });

  it("non accetta una fine che non segue l'inizio e non chiede conferma", async () => {
    const calls = staffApi(OPEN_HOURS);
    const { user } = renderApp('/gestionale/chiudi-campo');
    await fill(user, { hours: { from: '10:00', to: '09:00' } });
    await user.click(screen.getByRole('button', { name: 'Controlla e conferma' }));
    expect(await screen.findByText("L'ora di fine deve essere dopo quella di inizio.")).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('segnala i campi mancanti', async () => {
    staffApi(OPEN_HOURS);
    const { user } = renderApp('/gestionale/chiudi-campo');
    await user.click(await screen.findByRole('button', { name: 'Controlla e conferma' }));
    expect(screen.getByLabelText('Motivo')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Dal giorno')).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByLabelText('Dalle ore (primo giorno)')).not.toBeInTheDocument();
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
            customerId: CUSTOMER_ID, customerName: 'Mario Rossi',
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
