import { FEATURES } from '@palle/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, bookingView, INFO, rome, TODAY } from '../../test/fixtures';
import { meAs, featuresOn, mockApi, renderApp } from '../../test/render';
import { agendaEntry, CUSTOMER_ID, staffCustomer } from '../../test/staffFixtures';

type Routes = Parameters<typeof mockApi>[0];

function adminApi(extra: Routes = {}, role: 'admin' | 'reception' = 'admin') {
  return mockApi({
    'GET /api/public/features': featuresOn(...FEATURES),
    'GET /api/auth/me': meAs(role),
    'GET /api/public/info': { body: INFO },
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    [`GET /api/staff/agenda?date=${TODAY}`]: { body: [] },
    ...extra,
  });
}

/** Il segreto non compare in nessun valore degli archivi del browser. */
function expectNotStored(secret: string) {
  for (const storage of [localStorage, sessionStorage]) {
    for (let i = 0; i < storage.length; i += 1) expect(storage.getItem(storage.key(i) ?? '') ?? '').not.toContain(secret);
  }
}

describe('gestionale admin: menu e accesso', () => {
  it('l\'admin vede in più Prezzi, Orari e Account reception', async () => {
    adminApi();
    renderApp(`/gestionale/tabellone?giorno=${TODAY}`);
    const menu = await screen.findByRole('navigation', { name: 'Menu del gestionale' });
    const labels = within(menu).getAllByRole('link').map((link) => link.textContent);
    expect(labels).toEqual([
      'Oggi', 'Tabellone', 'Clienti', 'Chiudi campo', 'Non pagate', 'Rimborsi', 'Richieste',
      'Prezzi', 'Orari', 'Account reception',
    ]);
  });

  it('la reception non vede le voci admin e, se apre l\'indirizzo, torna all\'agenda', async () => {
    adminApi({}, 'reception');
    const { router } = renderApp('/gestionale/prezzi');
    expect(await screen.findByRole('heading', { name: 'Oggi' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/gestionale');
    const menu = screen.getByRole('navigation', { name: 'Menu del gestionale' });
    for (const name of ['Prezzi', 'Orari', 'Account reception']) {
      expect(within(menu).queryByRole('link', { name })).not.toBeInTheDocument();
    }
  });
});

describe('gestionale admin: prezzi', () => {
  it('cambia il prezzo di un campo solo dopo la conferma', async () => {
    const calls = adminApi({ 'PUT /api/admin/courts/11111111-1111-4111-8111-111111111111/price': { status: 204 } });
    const { user } = renderApp('/gestionale/prezzi');
    const field = await screen.findByLabelText('Prezzo di Tennis 1 (euro)');
    expect(field).toHaveValue('12,00');
    await user.clear(field);
    await user.type(field, '14,50');
    await user.click(screen.getByRole('button', { name: 'Cambia prezzo di Tennis 1' }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi cambiare il prezzo?' });
    expect(dialog).toHaveTextContent('Tennis 1');
    expect(dialog).toHaveTextContent(/12,00.*14,50/);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Sì, cambia il prezzo' }));

    expect(await screen.findByText('Prezzo di Tennis 1 aggiornato.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ priceCents: 1450 });
  });

  it('un importo non valido non apre la conferma', async () => {
    const calls = adminApi();
    const { user } = renderApp('/gestionale/prezzi');
    const field = await screen.findByLabelText('Prezzo di Tennis 1 (euro)');
    await user.clear(field);
    await user.type(field, 'abc');
    await user.click(screen.getByRole('button', { name: 'Cambia prezzo di Tennis 1' }));
    expect(await screen.findByText('Scrivi un importo in euro, per esempio 12,50.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});

describe('gestionale admin: orari', () => {
  const SETTINGS = { hours: { open: '09:00', close: '22:00' }, rules: INFO.rules, facilityInfo: {} };

  it('salva gli orari dopo la conferma e avvisa delle prenotazioni fuori orario', async () => {
    const calls = adminApi({
      'GET /api/admin/settings': { body: SETTINGS },
      'PATCH /api/admin/settings': { body: { settings: { hours: { open: '10:00', close: '21:00' }, rules: INFO.rules }, bookingsOutsideHours: ['b1', 'b2'] } },
    });
    const { user } = renderApp('/gestionale/orari');
    const open = await screen.findByLabelText('Apertura');
    expect(open).toHaveValue('09:00');
    await user.clear(open);
    await user.type(open, '10:00');
    const close = screen.getByLabelText('Chiusura');
    await user.clear(close);
    await user.type(close, '21:00');
    await user.click(screen.getByRole('button', { name: 'Salva gli orari' }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi cambiare gli orari?' });
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Sì, salva gli orari' }));

    expect(await screen.findByText(/Orari salvati/)).toBeInTheDocument();
    // L'avviso delle prenotazioni fuori orario è in tono di allarme, separato dalla conferma verde.
    expect(screen.getByRole('alert')).toHaveTextContent('prenotazioni future fuori dal nuovo orario: 2');
    expect(screen.getByRole('status')).toHaveTextContent('Orari salvati.');
    expect(screen.getByRole('status')).not.toHaveTextContent('fuori dal nuovo orario');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ hours: { open: '10:00', close: '21:00' } });
  });

  it('se non ci sono prenotazioni fuori orario non mostra l\'avviso', async () => {
    adminApi({
      'GET /api/admin/settings': { body: SETTINGS },
      'PATCH /api/admin/settings': { body: { settings: SETTINGS, bookingsOutsideHours: [] } },
    });
    const { user } = renderApp('/gestionale/orari');
    await user.click(await screen.findByRole('button', { name: 'Salva gli orari' }));
    await user.click(await screen.findByRole('button', { name: 'Sì, salva gli orari' }));
    expect(await screen.findByText('Orari salvati.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('la chiusura prima dell\'apertura non apre la conferma', async () => {
    const calls = adminApi({ 'GET /api/admin/settings': { body: SETTINGS } });
    const { user } = renderApp('/gestionale/orari');
    const close = await screen.findByLabelText('Chiusura');
    await user.clear(close);
    await user.type(close, '08:00');
    await user.click(screen.getByRole('button', { name: 'Salva gli orari' }));
    expect(await screen.findByText('La chiusura deve essere dopo l\'apertura.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });
});

describe('gestionale admin: account reception', () => {
  const ACCOUNTS = [
    { id: 'r1', login: 'marta', status: 'active', mustChangePassword: false, createdAt: '2026-10-01T08:00:00.000Z' },
    { id: 'r2', login: 'luca', status: 'disabled', mustChangePassword: true, createdAt: '2026-10-02T08:00:00.000Z' },
  ];

  it('elenca gli account con lo stato e propone l\'azione giusta per ciascuno', async () => {
    adminApi({ 'GET /api/admin/staff': { body: ACCOUNTS } });
    renderApp('/gestionale/account');
    const list = await screen.findByRole('list', { name: 'Account della reception' });
    const [marta, luca] = within(list).getAllByRole('listitem');
    expect(marta).toHaveTextContent('marta');
    expect(marta).toHaveTextContent('Attivo');
    expect(within(marta as HTMLElement).getByRole('button', { name: 'Disattiva marta' })).toBeInTheDocument();
    expect(within(marta as HTMLElement).queryByRole('button', { name: 'Riattiva marta' })).not.toBeInTheDocument();
    expect(luca).toHaveTextContent('Disattivato');
    expect(within(luca as HTMLElement).getByRole('button', { name: 'Riattiva luca' })).toBeInTheDocument();
    expect(within(luca as HTMLElement).getByRole('button', { name: 'Nuova password temporanea per luca' })).toBeInTheDocument();
  });

  it('un nuovo account mostra la password temporanea una sola volta e non la salva', async () => {
    const PASSWORD = 'Tmp-Staff-7710';
    const calls = adminApi({
      'GET /api/admin/staff': { body: ACCOUNTS },
      'POST /api/admin/staff': { status: 201, body: { userId: 'r3', temporaryPassword: PASSWORD } },
    });
    const { user } = renderApp('/gestionale/account');
    await user.click(await screen.findByRole('button', { name: 'Nuovo account' }));
    const form = await screen.findByRole('dialog', { name: 'Nuovo account della reception' });
    expect(screen.queryByText(PASSWORD)).not.toBeInTheDocument();
    await user.type(within(form).getByLabelText('Nome utente'), 'Giulia');
    await user.click(within(form).getByRole('button', { name: 'Crea l\'account' }));

    const shown = await screen.findByRole('dialog', { name: 'Password temporanea' });
    expect(within(shown).getByText(PASSWORD)).toHaveClass('text-4xl');
    expect(shown).toHaveTextContent('Questa password si vede una sola volta');
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/admin/staff')?.body).toEqual({ login: 'giulia' });
    expectNotStored(PASSWORD);

    await user.click(within(shown).getByRole('button', { name: 'Ho finito' }));
    expect(screen.queryByText(PASSWORD)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('un nome utente già usato è spiegato in parole semplici', async () => {
    adminApi({
      'GET /api/admin/staff': { body: ACCOUNTS },
      'POST /api/admin/staff': { status: 409, body: { error: { code: 'LOGIN_TAKEN' } } },
    });
    const { user } = renderApp('/gestionale/account');
    await user.click(await screen.findByRole('button', { name: 'Nuovo account' }));
    const form = await screen.findByRole('dialog', { name: 'Nuovo account della reception' });
    await user.type(within(form).getByLabelText('Nome utente'), 'marta');
    await user.click(within(form).getByRole('button', { name: 'Crea l\'account' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Questo nome utente è già in uso.');
  });

  it('un nome utente troppo corto non viene inviato', async () => {
    const calls = adminApi({ 'GET /api/admin/staff': { body: ACCOUNTS } });
    const { user } = renderApp('/gestionale/account');
    await user.click(await screen.findByRole('button', { name: 'Nuovo account' }));
    const form = await screen.findByRole('dialog', { name: 'Nuovo account della reception' });
    await user.type(within(form).getByLabelText('Nome utente'), 'ab');
    await user.click(within(form).getByRole('button', { name: 'Crea l\'account' }));
    expect(await within(form).findByText('Controlla questo campo.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('disattiva e riattiva dopo la conferma', async () => {
    const calls = adminApi({
      'GET /api/admin/staff': { body: ACCOUNTS },
      'POST /api/admin/staff/r1/disable': { status: 204 },
      'POST /api/admin/staff/r2/enable': { status: 204 },
    });
    const { user } = renderApp('/gestionale/account');
    await user.click(await screen.findByRole('button', { name: 'Disattiva marta' }));
    let dialog = await screen.findByRole('dialog', { name: 'Vuoi disattivare questo account?' });
    expect(calls.some((c) => c.path.endsWith('/disable'))).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Sì, disattiva' }));
    expect(await screen.findByText('Account di marta disattivato.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Riattiva luca' }));
    dialog = await screen.findByRole('dialog', { name: 'Vuoi riattivare questo account?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sì, riattiva' }));
    expect(await screen.findByText('Account di luca riattivato.')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/api/admin/staff/r2/enable')).toBe(true);
  });

  it('la password temporanea non sparisce per sbaglio: Esc e clic fuori non chiudono, solo «Ho finito»', async () => {
    const PASSWORD = 'Tmp-Reset-7788';
    adminApi({
      'GET /api/admin/staff': { body: ACCOUNTS },
      'POST /api/admin/staff/r1/temporary-password': { body: { temporaryPassword: PASSWORD } },
    });
    const { user } = renderApp('/gestionale/account');
    await user.click(await screen.findByRole('button', { name: 'Nuova password temporanea per marta' }));
    const confirm = await screen.findByRole('dialog', { name: 'Vuoi creare una password temporanea?' });
    await user.click(within(confirm).getByRole('button', { name: 'Sì, crea la password' }));
    const shown = await screen.findByRole('dialog', { name: 'Password temporanea' });

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Password temporanea' })).toBeInTheDocument();
    expect(screen.getByText(PASSWORD)).toBeInTheDocument();
    if (shown.parentElement) await user.click(shown.parentElement);
    expect(screen.getByText(PASSWORD)).toBeInTheDocument();

    await user.click(within(shown).getByRole('button', { name: 'Ho finito' }));
    expect(screen.queryByText(PASSWORD)).not.toBeInTheDocument();
  });

  it('la nuova password temporanea di un account si vede una sola volta', async () => {
    const PASSWORD = 'Tmp-Reset-5533';
    adminApi({
      'GET /api/admin/staff': { body: ACCOUNTS },
      'POST /api/admin/staff/r1/temporary-password': { body: { temporaryPassword: PASSWORD } },
    });
    const { user } = renderApp('/gestionale/account');
    await user.click(await screen.findByRole('button', { name: 'Nuova password temporanea per marta' }));
    const confirm = await screen.findByRole('dialog', { name: 'Vuoi creare una password temporanea?' });
    expect(screen.queryByText(PASSWORD)).not.toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Sì, crea la password' }));
    const shown = await screen.findByRole('dialog', { name: 'Password temporanea' });
    expect(within(shown).getByText(PASSWORD)).toBeInTheDocument();
    expectNotStored(PASSWORD);
    await user.click(within(shown).getByRole('button', { name: 'Ho finito' }));
    expect(screen.queryByText(PASSWORD)).not.toBeInTheDocument();
  });
});

describe('gestionale admin: annullo di un pagamento', () => {
  const DETAIL = {
    booking: {
      id: 'b1', courtId: 'c', customerId: CUSTOMER_ID, label: null, kind: 'standard', startsAt: rome(TODAY, '10:00'), endsAt: rome(TODAY, '11:00'),
      state: 'active', paymentState: 'paid', priceCents: 1200, priceNote: null, cancelReason: null, cancelNote: null, moves: [], priceChanges: [],
    },
    payments: [
      { id: 'p1', kind: 'payment', amountCents: 1200, receivedAt: rome(TODAY, '09:30'), note: null, voidedAt: null, voidReason: null },
      { id: 'p0', kind: 'payment', amountCents: 500, receivedAt: rome(TODAY, '09:00'), note: null, voidedAt: rome(TODAY, '09:10'), voidReason: 'Errore' },
      { id: 'p2', kind: 'refund', amountCents: 300, receivedAt: rome(TODAY, '09:40'), note: null, voidedAt: null, voidReason: null },
    ],
  };

  function detailApi(role: 'admin' | 'reception', extra: Routes = {}) {
    return adminApi(
      {
        [`GET /api/staff/agenda?date=${TODAY}`]: { body: [agendaEntry({ paymentState: 'paid' })] },
        'GET /api/staff/bookings/b1': { body: DETAIL },
        ...extra,
      },
      role,
    );
  }

  it('la reception non vede «Annulla pagamento»', async () => {
    detailApi('reception');
    const { user } = renderApp(`/gestionale/tabellone?giorno=${TODAY}`);
    await user.click(await screen.findByRole('button', { name: /^Dettaglio/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Dettaglio della prenotazione' });
    await within(dialog).findByText('Incasso in contanti');
    expect(within(dialog).queryByRole('button', { name: /Annulla pagamento/ })).not.toBeInTheDocument();
  });

  it("anche l'admin non lo vede se la prenotazione non risulta pagata", async () => {
    detailApi('admin', { 'GET /api/staff/bookings/b1': { body: { ...DETAIL, booking: { ...DETAIL.booking, paymentState: 'due' } } } });
    const { user } = renderApp(`/gestionale/tabellone?giorno=${TODAY}`);
    await user.click(await screen.findByRole('button', { name: /^Dettaglio/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Dettaglio della prenotazione' });
    await within(dialog).findByText('Incasso in contanti');
    expect(within(dialog).queryByRole('button', { name: /Annulla pagamento/ })).not.toBeInTheDocument();
  });

  it('l\'admin lo vede solo sugli incassi non annullati; senza motivazione non si può confermare', async () => {
    const calls = detailApi('admin', { 'POST /api/admin/payments/p1/void': { status: 204 } });
    const { user } = renderApp(`/gestionale/tabellone?giorno=${TODAY}`);
    await user.click(await screen.findByRole('button', { name: /^Dettaglio/ }));
    const detail = await screen.findByRole('dialog', { name: 'Dettaglio della prenotazione' });
    await within(detail).findByText('Incasso in contanti');
    expect(within(detail).getAllByRole('button', { name: /Annulla pagamento/ })).toHaveLength(1);

    await user.click(within(detail).getByRole('button', { name: /Annulla pagamento/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi annullare questo pagamento?' });
    const confirm = within(dialog).getByRole('button', { name: 'Sì, annulla il pagamento' });
    expect(confirm).toBeDisabled();
    expect(dialog).toHaveTextContent('Scrivi il motivo per continuare.');
    await user.type(within(dialog).getByLabelText('Motivo'), '   ');
    expect(confirm).toBeDisabled();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.type(within(dialog).getByLabelText('Motivo'), 'Importo sbagliato');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(await screen.findByText('Pagamento annullato.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ reason: 'Importo sbagliato' });
  });
});

describe('gestionale admin: strike e condoni nella scheda cliente', () => {
  const URL_PATH = `/gestionale/clienti/${CUSTOMER_ID}`;
  const debtCustomer = staffCustomer({
    activeStrikes: [{ id: 's1', kind: 'automatic', reason: null, bookingId: 'late', createdAt: rome(TODAY, '08:00') }],
    openDebt: { fineCents: 0, lateCancellationCents: 1200, totalCents: 1200, bookingIds: ['late'] },
    upcomingBookings: [],
    pastBookings: [
      bookingView({ id: 'late', state: 'late_cancelled', paymentState: 'due', cancellation: 'not_allowed' }),
      bookingView({ id: 'ok', state: 'active', paymentState: 'paid', cancellation: 'not_allowed' }),
    ],
  });

  function customerApi(role: 'admin' | 'reception', extra: Routes = {}) {
    return adminApi({ [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: debtCustomer }, ...extra }, role);
  }

  it('la reception non vede «Rimuovi strike» né «Condona»', async () => {
    customerApi('reception');
    renderApp(URL_PATH);
    await screen.findByRole('heading', { name: 'Mario Rossi', level: 1 });
    expect(screen.queryByRole('button', { name: /Rimuovi strike/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Condona/ })).not.toBeInTheDocument();
  });

  it('«Rimuovi strike» richiede una nota', async () => {
    const calls = customerApi('admin', { 'POST /api/admin/strikes/s1/remove': { status: 204 } });
    const { user } = renderApp(URL_PATH);
    await user.click(await screen.findByRole('button', { name: /^Rimuovi strike/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi rimuovere questo strike?' });
    const confirm = within(dialog).getByRole('button', { name: 'Sì, rimuovi lo strike' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Nota'), 'Errore nostro');
    await user.click(confirm);
    expect(await screen.findByText('Strike rimosso.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ note: 'Errore nostro' });
  });

  it('«Condona» compare solo sulla prenotazione con debito, richiede una nota e dice quanti strike si azzerano', async () => {
    const calls = customerApi('admin', { 'POST /api/admin/bookings/late/waive': { body: { strikesCleared: 1 } } });
    const { user } = renderApp(URL_PATH);
    const buttons = await screen.findAllByRole('button', { name: /^Condona/ });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi condonare questo debito?' });
    expect(dialog).toHaveTextContent('12,00');
    const confirm = within(dialog).getByRole('button', { name: 'Sì, condona' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Nota'), 'Cliente storico');
    await user.click(confirm);
    expect(await screen.findByText('Debito condonato. Strike azzerati: 1.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ note: 'Cliente storico' });
  });
});
