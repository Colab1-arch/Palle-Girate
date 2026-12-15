import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, bookingView, CARD_VALIDITY, rome, STATUS_OK, TENNIS_ID, TODAY } from '../../test/fixtures';
import { meAs, mockApi, renderApp } from '../../test/render';
import { CUSTOMER_ID, staffCustomer } from '../../test/staffFixtures';

const CUSTOMER_URL = `/gestionale/clienti/${CUSTOMER_ID}`;

function customerApi(customer: unknown, extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/auth/me': meAs('reception'),
    [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: customer },
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    ...extra,
  });
}

/** Debito di 72 €: una partita non pagata (con il suo strike) e una cancellazione tardiva. */
function settleCustomer(overrides: Record<string, unknown> = {}) {
  return staffCustomer({
    openDebt: { fineCents: 1200, lateCancellationCents: 6000, totalCents: 7200, bookingIds: ['fine', 'late'] },
    activeStrikes: [{ id: 's1', kind: 'automatic', reason: null, bookingId: 'fine', createdAt: rome('2026-10-18', '10:00') }],
    upcomingBookings: [bookingView({ id: 'late', state: 'late_cancelled', paymentState: 'due', cancellation: 'not_allowed', priceCents: 6000 })],
    pastBookings: [bookingView({ id: 'fine', paymentState: 'unpaid_strike', cancellation: 'not_allowed', startsAt: rome('2026-10-18', '09:00'), endsAt: rome('2026-10-18', '10:00') })],
    ...overrides,
  });
}

const HIT = {
  customerId: CUSTOMER_ID, firstName: 'Mario', lastName: 'Rossi', email: 'mario@example.com', cardNumber: 'ABCDEF1234', cardStatus: 'active', status: 'active',
};

describe('gestionale: cerca cliente', () => {
  it('un numero tessera esatto apre subito la scheda, senza elenco', async () => {
    const calls = customerApi(staffCustomer(), {
      'GET /api/staff/cards/by-number/ABCDEF1234': { body: { customerId: CUSTOMER_ID, cardStatus: 'active' } },
    });
    const { user, router } = renderApp('/gestionale/cerca');
    await user.type(await screen.findByLabelText('Nome, email o numero tessera'), 'abcdef1234{Enter}');

    expect(await screen.findByRole('heading', { name: 'Mario Rossi', level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(CUSTOMER_URL);
    expect(calls.some((c) => c.path === '/api/staff/cards/by-number/ABCDEF1234')).toBe(true);
    expect(calls.some((c) => c.path.startsWith('/api/staff/customers?q='))).toBe(false);
  });

  it('un nome mostra l\'elenco dei risultati con la scheda da aprire', async () => {
    const calls = customerApi(staffCustomer(), { 'GET /api/staff/customers?q=ross': { body: [HIT] } });
    const { user, router } = renderApp('/gestionale/cerca');
    await user.type(await screen.findByLabelText('Nome, email o numero tessera'), 'ross{Enter}');

    const list = await screen.findByRole('list', { name: 'Risultati della ricerca' });
    const item = within(list).getByRole('listitem');
    expect(item).toHaveTextContent('Mario Rossi');
    expect(item).toHaveTextContent('mario@example.com');
    expect(item).toHaveTextContent('Tessera ABCDEF1234 (Attiva)');
    expect(calls.some((c) => c.path.startsWith('/api/staff/cards/by-number'))).toBe(false);
    expect(router.state.location.search).toBe('?q=ross');

    await user.click(within(item).getByRole('link', { name: 'Apri la scheda' }));
    expect(await screen.findByRole('heading', { name: 'Mario Rossi', level: 1 })).toBeInTheDocument();
  });

  it('dieci lettere che non sono una tessera si cercano come nome', async () => {
    const calls = customerApi(staffCustomer(), { 'GET /api/staff/customers?q=Montefiore': { body: [HIT] } });
    const { user } = renderApp('/gestionale/cerca');
    await user.type(await screen.findByLabelText('Nome, email o numero tessera'), 'Montefiore{Enter}');
    expect(await screen.findByRole('list', { name: 'Risultati della ricerca' })).toBeInTheDocument();
    expect(calls.map((c) => c.path)).toContain('/api/staff/cards/by-number/MONTEFIORE');
  });

  it('chiede almeno due caratteri e dice quando non trova nessuno', async () => {
    customerApi(staffCustomer(), { 'GET /api/staff/customers?q=zz': { body: [] } });
    const { user } = renderApp('/gestionale/cerca');
    const field = await screen.findByLabelText('Nome, email o numero tessera');
    await user.type(field, 'a{Enter}');
    expect(await screen.findByText('Scrivi almeno 2 caratteri.')).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, 'zz{Enter}');
    expect(await screen.findByText('Nessun cliente trovato.')).toBeInTheDocument();
  });
});

describe('gestionale: scheda cliente', () => {
  it('mostra dati, telefono, tessera, strike, debito e prenotazioni', async () => {
    customerApi(
      staffCustomer({
        activeStrikes: [{ id: 's1', kind: 'automatic', reason: null, bookingId: 'b9', createdAt: rome(TODAY, '10:00') }],
        openDebt: { fineCents: 1200, lateCancellationCents: 6000, totalCents: 7200, bookingIds: ['b9', 'b8'] },
        eligibility: { eligible: false, reason: 'STRIKE_BLOCKED' },
      }),
    );
    renderApp(CUSTOMER_URL);
    expect(await screen.findByRole('heading', { name: 'Mario Rossi', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('mario@example.com')).toBeInTheDocument();
    expect(screen.getByText('+393331234567')).toBeInTheDocument();
    expect(screen.getByText('ABCDEF1234')).toBeInTheDocument();
    expect(screen.getByText('Attiva')).toBeInTheDocument();
    expect(screen.getByText('Strike attivi: 1')).toBeInTheDocument();
    expect(screen.getByText('Non può prenotare: ha due o più strike.')).toBeInTheDocument();
    expect(screen.getByText(/Debito aperto: 72,00/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Prossime prenotazioni' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Stampa tessera' })).toHaveAttribute('href', `/gestionale/tessera/${CUSTOMER_ID}`);
    // Funzioni nascoste (D22).
    expect(screen.queryByText(/strike manual|sostitu|fotocamera/i)).not.toBeInTheDocument();
  });

  it('attiva la tessera in attesa solo dopo la conferma', async () => {
    const calls = customerApi(staffCustomer({ card: { id: 'c1', number: 'ABCDEF1234', status: 'pending', blockReason: null } }), {
      'POST /api/staff/cards/c1/activate': { status: 204 },
    });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Attiva' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi attivare la tessera?' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Sì, attiva' }));
    expect(await screen.findByText('Tessera attivata.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/staff/cards/c1/activate')).toBe(true);
  });

  it('blocca la tessera con il motivo «smarrita» o «altro»', async () => {
    const calls = customerApi(staffCustomer(), { 'POST /api/staff/cards/c1/block': { status: 204 } });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Blocca' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi bloccare la tessera?' });
    const reason = within(dialog).getByLabelText('Motivo');
    expect(within(reason).getAllByRole('option').map((o) => o.textContent)).toEqual(['Smarrita', 'Altro motivo']);
    await user.selectOptions(reason, 'other');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, blocca' }));
    expect(await screen.findByText('Tessera bloccata.')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/api/staff/cards/c1/block')?.body).toEqual({ reason: 'other' });
  });

  it('sblocca una tessera bloccata', async () => {
    const calls = customerApi(staffCustomer({ card: { id: 'c1', number: 'ABCDEF1234', status: 'blocked', blockReason: 'lost' } }), {
      'POST /api/staff/cards/c1/unblock': { status: 204 },
    });
    const { user } = renderApp(CUSTOMER_URL);
    expect(await screen.findByText('Motivo del blocco: Smarrita')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Blocca' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sblocca' }));
    await user.click(await screen.findByRole('button', { name: 'Sì, sblocca' }));
    expect(await screen.findByText('Tessera sbloccata.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/staff/cards/c1/unblock')).toBe(true);
  });

  it('«Salda tutto» chiede conferma con l\'importo sul pulsante e salda il debito', async () => {
    const calls = customerApi(settleCustomer(), {
      [`POST /api/staff/customers/${CUSTOMER_ID}/settle`]: { body: { paymentIds: ['p1', 'p2'], totalCents: 7200, strikesCleared: 1 } },
    });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Salda tutto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi saldare tutti i debiti?' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: /^Incassato · 72\s€$/ }));
    expect(await screen.findByText(/Debiti saldati: incassati 72,00/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === `/api/staff/customers/${CUSTOMER_ID}/settle`)).toBe(true);
  });

  it('«Salda tutto» dice di chi è il debito e mostra una riga per prenotazione, con il totale', async () => {
    customerApi(settleCustomer());
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Salda tutto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi saldare tutti i debiti?' });
    expect(dialog).toHaveTextContent('Mario Rossi2 prenotazioni da pagare');
    const rows = within(within(dialog).getByRole('list', { name: 'Prenotazioni da pagare' })).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/domenica 18 ottobre · 09:00–10:00.*Tennis 1.*Non pagata.*12\s€/);
    expect(rows[1]).toHaveTextContent(/martedì 20 ottobre · 10:00–11:00.*Tennis 1.*Cancellata in ritardo.*60\s€/);
    expect(dialog).toHaveTextContent(/Da incassare\s*72\s€/);
    expect(dialog).toHaveTextContent('PagamentoIn contanti');
  });

  it('con una partita non pagata dice che lo strike si toglie', async () => {
    customerApi(settleCustomer());
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Salda tutto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi saldare tutti i debiti?' });
    expect(within(dialog).getByText('Lo strike si toglie')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Pagate le partite non pagate, il cliente torna a zero strike.');
  });

  it('con sole cancellazioni tardive non promette di togliere gli strike', async () => {
    customerApi(settleCustomer({
      openDebt: { fineCents: 0, lateCancellationCents: 6000, totalCents: 6000, bookingIds: ['late'] },
      pastBookings: [],
    }));
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Salda tutto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi saldare tutti i debiti?' });
    expect(dialog).toHaveTextContent('1 prenotazione da pagare');
    expect(dialog).not.toHaveTextContent(/strike/i);
  });

  it('un debito che non è tra le prenotazioni della scheda resta nel conto, in una riga a parte', async () => {
    customerApi(settleCustomer({
      openDebt: { fineCents: 3200, lateCancellationCents: 6000, totalCents: 9200, bookingIds: ['fine', 'late', 'old'] },
    }));
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Salda tutto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi saldare tutti i debiti?' });
    const rows = within(within(dialog).getByRole('list', { name: 'Prenotazioni da pagare' })).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[2]).toHaveTextContent(/Altre prenotazioni da pagare.*20\s€/);
    expect(dialog).toHaveTextContent(/Da incassare\s*92\s€/);
  });

  it('«Avvisa» (solo admin) chiama la rotta e mostra la data dell\'avviso', async () => {
    const debt = { fineCents: 1200, lateCancellationCents: 0, totalCents: 1200, bookingIds: ['b9'] };
    const remindedAt = rome(TODAY, '09:30');
    const calls = customerApi(staffCustomer({ openDebt: debt }), {
      'GET /api/auth/me': meAs('admin'),
      [`POST /api/staff/customers/${CUSTOMER_ID}/payment-reminder`]: { body: { remindedAt } },
    });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Avvisa' }));
    expect(await screen.findByText('Avvisato il 19/10/2026 alle 09:30')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === `/api/staff/customers/${CUSTOMER_ID}/payment-reminder`)).toBe(true);
  });

  it('la reception non vede «Avvisa», nemmeno con un avviso già dato', async () => {
    const debt = { fineCents: 1200, lateCancellationCents: 0, totalCents: 1200, bookingIds: ['b9'] };
    const paymentReminder = { remindedAt: rome(TODAY, '08:15'), totalCents: 1200, bookings: [] };
    customerApi(staffCustomer({ openDebt: debt, paymentReminder }));
    renderApp(CUSTOMER_URL);
    expect(await screen.findByRole('button', { name: 'Salda tutto' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Avvisa' })).not.toBeInTheDocument();
  });

  it('con un avviso già dato l\'admin vede la data dell\'ultimo avviso', async () => {
    const debt = { fineCents: 1200, lateCancellationCents: 0, totalCents: 1200, bookingIds: ['b9'] };
    const paymentReminder = { remindedAt: rome(TODAY, '08:15'), totalCents: 1200, bookings: [] };
    customerApi(staffCustomer({ openDebt: debt, paymentReminder }), { 'GET /api/auth/me': meAs('admin') });
    renderApp(CUSTOMER_URL);
    expect(await screen.findByText('Avvisato il 19/10/2026 alle 08:15')).toBeInTheDocument();
  });

  it('una prenotazione pagata e cancellata dall\'ASD non si legge «Annullata per chiusura»', async () => {
    customerApi(staffCustomer({
      upcomingBookings: [],
      pastBookings: [
        bookingView({ id: 'b7', state: 'closure_cancelled', paymentState: 'paid', cancellation: 'not_allowed', cancelReason: 'admin_cancelled', adminNote: 'campo allagato' }),
        bookingView({ id: 'b8', state: 'closure_cancelled', paymentState: 'paid', cancellation: 'not_allowed', cancelReason: 'closure' }),
      ],
    }));
    renderApp(CUSTOMER_URL);
    expect(await screen.findByText('Cancellata dall\'ASD')).toBeInTheDocument();
    expect(screen.getAllByText('Annullata per chiusura')).toHaveLength(1);
  });

  it('una prenotazione annullata dalla cancellazione dell\'account non si legge «Annullata per chiusura»', async () => {
    customerApi(staffCustomer({
      upcomingBookings: [],
      pastBookings: [
        bookingView({ id: 'b9', state: 'closure_cancelled', paymentState: 'paid', cancellation: 'not_allowed', cancelReason: 'account_deleted' }),
      ],
    }));
    renderApp(CUSTOMER_URL);
    expect(await screen.findByText('Annullata: account cancellato')).toBeInTheDocument();
    expect(screen.queryByText('Annullata per chiusura')).not.toBeInTheDocument();
  });

  it('senza debito non offre «Salda tutto»', async () => {
    customerApi(staffCustomer());
    renderApp(CUSTOMER_URL);
    expect(await screen.findByText('Nessun debito.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salda tutto' })).not.toBeInTheDocument();
  });

  it('incassa una prenotazione dalla scheda, dopo la conferma', async () => {
    const calls = customerApi(staffCustomer(), {
      'POST /api/staff/bookings/b1/payments': { status: 201, body: { paymentId: 'p1', strikesCleared: 1 } },
    });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: /^Incassa/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi incassare questa prenotazione?' });
    await user.click(within(dialog).getByRole('button', { name: /^Incassato/ }));
    expect(await screen.findByText(/Incasso registrato\. Gli strike del cliente sono stati azzerati \(1\)/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/staff/bookings/b1/payments')).toBe(true);
  });

  it('cancella una prenotazione gratuita dopo la conferma', async () => {
    const calls = customerApi(staffCustomer(), {
      'POST /api/staff/bookings/b1/cancel': { body: { booking: { id: 'b1' }, kind: 'free', refundId: null } },
    });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: /^Cancella/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi cancellare questa prenotazione?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sì, cancella' }));
    expect(await screen.findByText('Prenotazione cancellata.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/staff/bookings/b1/cancel')).toBe(true);
  });
});

describe('gestionale: la finestra di cancellazione (bozza cancella.html)', () => {
  async function openCancel(booking: Record<string, unknown>) {
    customerApi(staffCustomer({ upcomingBookings: [bookingView(booking)] }));
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: /^Cancella/ }));
    return screen.findByRole('dialog', { name: 'Vuoi cancellare questa prenotazione?' });
  }

  it('in alto dice quale prenotazione: campo, cliente, giorno, orario, prezzo e se è pagata', async () => {
    const dialog = await openCancel({});
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/Mario Rossi · martedì 20 ottobre · 10:00–11:00 · 12\s€/);
    expect(within(dialog).getByText('Da pagare')).toBeInTheDocument();
  });

  it('normale e da pagare: gratuita, non deve niente', async () => {
    const dialog = await openCancel({});
    expect(within(dialog).getByText('Gratuita')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Mancano più di 2 ore all\'inizio: non deve niente.');
  });

  it('tardiva e da pagare: deve comunque l\'importo, e senza pagamento arriva uno strike a fine partita', async () => {
    const dialog = await openCancel({ cancellation: 'late' });
    expect(dialog).toHaveTextContent('cancellazione tardiva');
    expect(within(dialog).getByText(/^Deve comunque 12\s€$/)).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Mancano meno di 2 ore all\'inizio. Se non paga entro le 11:00 riceve uno strike.');
  });

  it('normale e già pagata: i contanti da restituire sono la cosa da fare', async () => {
    const dialog = await openCancel({ paymentState: 'paid' });
    expect(within(dialog).getByText('Pagata')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Da fare dopo la conferma');
    expect(within(dialog).getByText(/^Restituisci 12\s€ in contanti$/)).toBeInTheDocument();
  });

  it('tardiva e già pagata: nessun rimborso, l\'importo resta incassato', async () => {
    const dialog = await openCancel({ paymentState: 'paid', cancellation: 'late' });
    expect(within(dialog).getByText('Nessun rimborso')).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/i 12\s€ già pagati restano incassati/);
  });

  it('«Sì, cancella» ha lo stile delle azioni che tolgono qualcosa', async () => {
    const dialog = await openCancel({});
    expect(within(dialog).getByRole('button', { name: 'Sì, cancella' })).toHaveClass('text-busy-fg');
  });
});

describe('gestionale: avviso dopo una cancellazione tardiva', () => {
  async function cancelLate(paymentState: string, result: unknown) {
    customerApi(staffCustomer({ upcomingBookings: [bookingView({ id: 'late', paymentState, cancellation: 'late' })] }), {
      'POST /api/staff/bookings/late/cancel': { body: result },
    });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: /^Cancella/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sì, cancella' }));
  }

  it("se il cliente non aveva pagato, l'importo è dovuto", async () => {
    await cancelLate('due', { booking: { id: 'late' }, kind: 'late', refundId: null });
    expect(await screen.findByRole('status')).toHaveTextContent(/Prenotazione cancellata\. L'importo di 12,00.€ è comunque dovuto\./);
  });

  it("se il cliente aveva già pagato, l'importo resta incassato e non è «dovuto»", async () => {
    await cancelLate('paid', { booking: { id: 'late' }, kind: 'late', refundId: null });
    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent('Il cliente aveva già pagato 12,00');
    expect(notice).toHaveTextContent('resta incassato');
    expect(notice).not.toHaveTextContent('dovuto');
  });
});

describe('gestionale: password temporanea', () => {
  const PASSWORD = 'Tmp-Pass-4821';
  const URL_PATH = `/api/staff/customers/${CUSTOMER_ID}/temporary-password`;

  it('si vede solo dopo la generazione, in grande e una sola volta, e non viene salvata', async () => {
    const calls = customerApi(staffCustomer(), { [`POST ${URL_PATH}`]: { body: { temporaryPassword: PASSWORD } } });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Password temporanea' }));

    const confirm = await screen.findByRole('dialog', { name: 'Vuoi creare una password temporanea?' });
    expect(screen.queryByText(PASSWORD)).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(confirm).getByRole('button', { name: 'Sì, crea la password' }));
    const shown = await screen.findByRole('dialog', { name: 'Password temporanea' });
    const value = within(shown).getByText(PASSWORD);
    expect(value).toHaveClass('text-4xl');
    expect(shown).toHaveTextContent('Questa password si vede una sola volta');

    // Non finisce negli archivi del browser.
    for (const storage of [localStorage, sessionStorage]) {
      for (let i = 0; i < storage.length; i += 1) {
        expect(storage.getItem(storage.key(i) ?? '') ?? '').not.toContain(PASSWORD);
      }
    }

    await user.click(within(shown).getByRole('button', { name: 'Ho finito' }));
    expect(screen.queryByText(PASSWORD)).not.toBeInTheDocument();

    // Riaprendo la finestra si riparte dalla conferma: la vecchia password non si rivede.
    await user.click(screen.getByRole('button', { name: 'Password temporanea' }));
    expect(await screen.findByRole('dialog', { name: 'Vuoi creare una password temporanea?' })).toBeInTheDocument();
    expect(screen.queryByText(PASSWORD)).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path === URL_PATH)).toHaveLength(1);
    expect(calls.every((c) => c.method !== 'GET' || !c.path.includes(PASSWORD))).toBe(true);
  });

  it('se la generazione fallisce non mostra nessuna password', async () => {
    customerApi(staffCustomer(), { [`POST ${URL_PATH}`]: { status: 500, body: { error: { code: 'INTERNAL' } } } });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Password temporanea' }));
    await user.click(await screen.findByRole('button', { name: 'Sì, crea la password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('C\'è stato un problema da parte nostra');
    expect(screen.queryByRole('dialog', { name: 'Password temporanea' })).not.toBeInTheDocument();
  });
});

describe('gestionale: prenota per questo cliente', () => {
  it('sceglie una fascia libera, mostra il riepilogo e prenota solo dopo la conferma', async () => {
    const calls = customerApi(staffCustomer(), { 'POST /api/staff/bookings': { status: 201, body: { id: 'new' } } });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Prenota per questo cliente' }));

    const dialog = await screen.findByRole('dialog', { name: 'Prenota per Mario Rossi' });
    expect(within(dialog).getByRole('button', { name: 'Prenota' })).toBeDisabled();
    await user.click(within(dialog).getByRole('radio', { name: /Tennis 1/ }));
    await user.click(within(dialog).getByRole('radio', { name: '12:00' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Prenota' }));
    expect(await screen.findByText(/Prenotazione fatta: Tennis 1/)).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/api/staff/bookings');
    expect(post?.body).toEqual({ courtId: TENNIS_ID, startsAt: rome(TODAY, '12:00'), customerId: CUSTOMER_ID });
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  });

  it('se il cliente non può prenotare lo dice a parole pensate per la reception', async () => {
    customerApi(staffCustomer({ ...STATUS_OK }), {
      'POST /api/staff/bookings': { status: 403, body: { error: { code: 'CARD_NOT_ACTIVE' } } },
    });
    const { user } = renderApp(CUSTOMER_URL);
    await user.click(await screen.findByRole('button', { name: 'Prenota per questo cliente' }));
    await user.click(await screen.findByRole('radio', { name: /Tennis 1/ }));
    await user.click(await screen.findByRole('radio', { name: '12:00' }));
    await user.click(screen.getByRole('button', { name: 'Prenota' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La tessera del cliente non è attiva: attivala prima di prenotare.');
  });
});

describe('gestionale: prenota per chi subentra («Libera e prenota»)', () => {
  const handover = (time: string) => `campo=${TENNIS_ID}&dalle=${encodeURIComponent(rome(TODAY, time))}`;

  it('la ricerca dice che il campo è stato liberato e porta campo e ora alla scheda aperta dall\'elenco', async () => {
    customerApi(staffCustomer(), { 'GET /api/staff/customers?q=ross': { body: [HIT] } });
    const { user, router } = renderApp(`/gestionale/cerca?${handover('12:00')}`);
    expect(await screen.findByText('Campo liberato dalle 12:00. Cerca chi subentra: la prenotazione si aprirà già su quel campo e su quell\'ora.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Nome, email o numero tessera'), 'ross{Enter}');

    const list = await screen.findByRole('list', { name: 'Risultati della ricerca' });
    await user.click(within(list).getByRole('link', { name: 'Apri la scheda' }));
    await screen.findByRole('heading', { name: 'Mario Rossi', level: 1 });
    expect(router.state.location.pathname).toBe(CUSTOMER_URL);
    expect(new URLSearchParams(router.state.location.search).get('dalle')).toBe(rome(TODAY, '12:00'));
  });

  it('anche il numero tessera porta campo e ora alla scheda', async () => {
    customerApi(staffCustomer(), {
      'GET /api/staff/cards/by-number/ABCDEF1234': { body: { customerId: CUSTOMER_ID, cardStatus: 'active' } },
    });
    const { user, router } = renderApp(`/gestionale/cerca?${handover('12:00')}`);
    await user.type(await screen.findByLabelText('Nome, email o numero tessera'), 'abcdef1234{Enter}');
    await screen.findByRole('heading', { name: 'Mario Rossi', level: 1 });
    expect(new URLSearchParams(router.state.location.search).get('campo')).toBe(TENNIS_ID);
  });

  it('la scheda apre subito la prenotazione già su campo, giorno e ora liberati', async () => {
    const calls = customerApi(staffCustomer(), { 'POST /api/staff/bookings': { status: 201, body: { id: 'new' } } });
    const { user, router } = renderApp(`${CUSTOMER_URL}?${handover('12:00')}`);

    const dialog = await screen.findByRole('dialog', { name: 'Prenota per Mario Rossi' });
    expect(await within(dialog).findByRole('radio', { name: /Tennis 1/ })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByRole('radio', { name: '12:00' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Prenota' }));

    expect(await screen.findByText(/Prenotazione fatta: Tennis 1/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ courtId: TENNIS_ID, startsAt: rome(TODAY, '12:00'), customerId: CUSTOMER_ID });
    // Fatto: un nuovo «Prenota per questo cliente» riparte da zero.
    expect(router.state.location.search).toBe('');
  });

  it('se quell\'ora non è più libera sceglie solo campo e giorno, e non si può confermare', async () => {
    customerApi(staffCustomer());
    renderApp(`${CUSTOMER_URL}?${handover('10:00')}`);

    const dialog = await screen.findByRole('dialog', { name: 'Prenota per Mario Rossi' });
    expect(await within(dialog).findByRole('radio', { name: /Tennis 1/ })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).queryByRole('radio', { name: '10:00' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Prenota' })).toBeDisabled();
  });

  it('chiudendo la finestra la scheda torna normale', async () => {
    customerApi(staffCustomer());
    const { user, router } = renderApp(`${CUSTOMER_URL}?${handover('12:00')}`);
    const dialog = await screen.findByRole('dialog', { name: 'Prenota per Mario Rossi' });
    await user.click(within(dialog).getByRole('button', { name: 'Annulla' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
    expect(router.state.location.search).toBe('');
  });
});

describe('gestionale: scadenza e rinnovo della tessera', () => {
  const card = (overrides: Record<string, unknown>) => ({ id: 'c1', number: 'ABCDEF1234', status: 'active', blockReason: null, ...CARD_VALIDITY, ...overrides });

  it('l\'admin vede la scadenza e «Rinnova»; dopo la conferma chiama il rinnovo e mostra la nuova data', async () => {
    const calls = customerApi(staffCustomer({ card: card({}) }), {
      'GET /api/auth/me': meAs('admin'),
      'POST /api/staff/cards/c1/renew': { body: { validFrom: '2026-12-14', validUntil: '2028-12-13' } },
    });
    const { user } = renderApp(CUSTOMER_URL);
    expect(await screen.findByText('Valida fino al 13/12/2027')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Rinnova' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi rinnovare la tessera?' });
    expect(dialog).toHaveTextContent('varrà fino al 13/12/2028');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Sì, rinnova' }));
    expect(await screen.findByText('Tessera rinnovata: vale fino al 13/12/2028.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/staff/cards/c1/renew')).toBe(true);
  });

  it('una tessera scaduta mostra la data di scadenza', async () => {
    customerApi(staffCustomer({ card: card({ expired: true }), eligibility: { eligible: false, reason: 'CARD_EXPIRED' } }), { 'GET /api/auth/me': meAs('admin') });
    renderApp(CUSTOMER_URL);
    expect(await screen.findByText('Scaduta il 13/12/2027')).toBeInTheDocument();
    expect(screen.getByText('Non può prenotare: la tessera è scaduta.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rinnova' })).toBeInTheDocument();
  });

  it.each([
    ['bloccata', { status: 'blocked', blockReason: 'lost' }, 'Bloccata', 'admin'],
    ['in attesa', { status: 'pending', validFrom: null, validUntil: null }, 'In attesa di attivazione', 'admin'],
    ['attiva, per la reception', {}, 'Attiva', 'reception'],
  ] as const)('«Rinnova» non c\'è per una tessera %s', async (_name, overrides, label, role) => {
    customerApi(staffCustomer({ card: card(overrides) }), { 'GET /api/auth/me': meAs(role) });
    renderApp(CUSTOMER_URL);
    await screen.findByText(label);
    expect(screen.queryByRole('button', { name: 'Rinnova' })).not.toBeInTheDocument();
  });
});
