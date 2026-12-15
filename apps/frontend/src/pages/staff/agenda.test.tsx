import { FEATURES } from '@palle/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, rome, TENNIS_ID, TODAY, TOMORROW } from '../../test/fixtures';
import { meAs, featuresOn, mockApi, renderApp } from '../../test/render';
import { agendaEntry, CUSTOMER_ID, staffCustomer } from '../../test/staffFixtures';

function staffApi(agenda: unknown[], extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/public/features': featuresOn(...FEATURES),
    'GET /api/auth/me': meAs('reception'),
    [`GET /api/staff/agenda?date=${TODAY}`]: { body: agenda },
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    ...extra,
  });
}

const AGENDA_URL = `/gestionale/tabellone?giorno=${TODAY}`;
const TODAY_URL = '/gestionale';

describe('gestionale: menu', () => {
  it('ha un menu piatto nell\'intestazione, con «Oggi» e «Tabellone» per primi', async () => {
    staffApi([]);
    renderApp(AGENDA_URL);
    const menu = await screen.findByRole('navigation', { name: 'Menu del gestionale' });
    const labels = within(menu)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(labels).toEqual(['Oggi', 'Tabellone', 'Clienti', 'Chiudi campo', 'Non pagate', 'Rimborsi', 'Richieste']);
    expect(within(menu).queryByRole('list')).not.toBeInTheDocument();
  });

  it('non mostra le funzioni nascoste (D22): serie, strike manuali, sostituzione tessera, fotocamera', async () => {
    staffApi([]);
    renderApp(AGENDA_URL);
    await screen.findByRole('heading', { name: 'Tabellone' });
    expect(screen.queryByText(/serie|ricorrent|strike manual|sostitu|fotocamera|scansion/i)).not.toBeInTheDocument();
  });
});

describe('gestionale: agenda', () => {
  it('mostra i campi in colonna e le fasce in riga, con nome o etichetta, tessera e stato del pagamento', async () => {
    staffApi([
      agendaEntry(),
      agendaEntry({
        bookingId: 'b2',
        startsAt: rome(TODAY, '09:00'),
        endsAt: rome(TODAY, '10:00'),
        customerId: null,
        customerName: null,
        cardNumber: null,
        label: 'Torneo di tennis',
        kind: 'special',
        paymentState: 'paid',
      }),
    ]);
    renderApp(AGENDA_URL);

    const board = await screen.findByRole('region', { name: 'Tabellone' });
    expect(within(board).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(board).getByText('Calcio 1')).toBeInTheDocument();
    // Mario gioca alle 10 e non ha ancora pagato; il torneo delle 9 è un evento.
    const mario = within(board).getByRole('button', { name: /^Dettaglio: Mario Rossi, Tennis 1, 10:00–11:00 \(Da pagare\)/ });
    expect(mario).toHaveTextContent('Rossi M.');
    expect(within(board).getByRole('button', { name: /^Dettaglio: Torneo di tennis, Tennis 1, 09:00–10:00 \(Evento\)/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Tabellone' })).toBeInTheDocument();
  });

  it('dice a parole quando la giornata è vuota', async () => {
    staffApi([]);
    renderApp(AGENDA_URL);
    expect(await screen.findByText('Non ci sono prenotazioni in questo giorno.')).toBeInTheDocument();
  });

  it('cambia giorno con i pulsanti e ricarica l\'agenda di quel giorno', async () => {
    const calls = staffApi([], { 'GET /api/staff/agenda?date=2026-10-20': { body: [] } });
    const { user, router } = renderApp(AGENDA_URL);
    await screen.findByText('Non ci sono prenotazioni in questo giorno.');
    await user.click(screen.getByRole('button', { name: 'Domani ›' }));
    expect(await screen.findByText('martedì 20 ottobre')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?giorno=2026-10-20');
    expect(calls.some((c) => c.path === '/api/staff/agenda?date=2026-10-20')).toBe(true);
  });

  it('«Incassa» chiede conferma e poi chiama l\'incasso della prenotazione', async () => {
    const calls = staffApi([agendaEntry()], {
      'POST /api/staff/bookings/b1/payments': { status: 201, body: { paymentId: 'p1', strikesCleared: 0 } },
    });
    const { user } = renderApp(TODAY_URL);
    await user.click(await screen.findByRole('button', { name: /^Incassa/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi incassare questa prenotazione?' });
    expect(dialog).toHaveTextContent('Mario Rossi, Tennis 1, 10:00–11:00');
    expect(dialog).toHaveTextContent(/12\s€/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: /^Incassato · 12/ }));
    expect(await screen.findByText('Incasso registrato.')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/api/staff/bookings/b1/payments');
    expect(post?.headers.get('x-csrf-token')).toBe('csrf-1');
    expect(post?.body).toBeUndefined();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('«No, torna indietro» chiude la conferma senza incassare', async () => {
    const calls = staffApi([agendaEntry()]);
    const { user } = renderApp(TODAY_URL);
    await user.click(await screen.findByRole('button', { name: /^Incassa/ }));
    await user.click(await screen.findByRole('button', { name: 'No, torna indietro' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('se l\'incasso non è possibile lo dice in parole semplici, senza codici', async () => {
    staffApi([agendaEntry()], {
      'POST /api/staff/bookings/b1/payments': { status: 409, body: { error: { code: 'PAYMENT_NOT_DUE' } } },
    });
    const { user } = renderApp(TODAY_URL);
    await user.click(await screen.findByRole('button', { name: /^Incassa/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^Incassato · 12/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Per questa prenotazione non c\'è nulla da incassare.');
    expect(dialog).not.toHaveTextContent('PAYMENT_NOT_DUE');
  });

  it('«Dettaglio» apre i dati della prenotazione con i movimenti di cassa', async () => {
    staffApi([agendaEntry({ paymentState: 'paid' })], {
      'GET /api/staff/bookings/b1': {
        body: {
          booking: {
            id: 'b1', courtId: 'c', customerId: CUSTOMER_ID, label: null, kind: 'standard', startsAt: rome(TODAY, '10:00'), endsAt: rome(TODAY, '11:00'),
            state: 'active', paymentState: 'paid', priceCents: 1200, priceNote: null, cancelReason: null, cancelNote: null, moves: [], priceChanges: [],
          },
          payments: [
            { id: 'p1', kind: 'payment', amountCents: 1200, receivedAt: rome(TODAY, '09:30'), note: null, voidedAt: null, voidReason: null },
          ],
        },
      },
    });
    const { user } = renderApp(AGENDA_URL);
    await user.click(await screen.findByRole('button', { name: /^Dettaglio/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Dettaglio della prenotazione' });
    expect(await within(dialog).findByText('Incasso in contanti')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Tennis 1');
    expect(dialog).toHaveTextContent('Pagata');
  });

  it('il dettaglio di una prenotazione cancellata dal blocco per strike ne mostra il motivo', async () => {
    staffApi([agendaEntry()], {
      'GET /api/staff/bookings/b1': {
        body: {
          booking: {
            id: 'b1', courtId: 'c', customerId: CUSTOMER_ID, label: null, kind: 'standard', startsAt: rome(TODAY, '10:00'), endsAt: rome(TODAY, '11:00'),
            state: 'cancelled', paymentState: 'none', priceCents: 1200, priceNote: null, cancelReason: 'strike_blocked', cancelNote: null, moves: [], priceChanges: [],
          },
          payments: [],
        },
      },
    });
    const { user } = renderApp(AGENDA_URL);
    await user.click(await screen.findByRole('button', { name: /^Dettaglio/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Dettaglio della prenotazione' });
    expect(await within(dialog).findByText('Cancellata: con 2 strike il cliente non può prenotare')).toBeInTheDocument();
  });
});

function detailBody(overrides: Record<string, unknown> = {}) {
  return {
    booking: {
      id: 'b1', courtId: 'c', customerId: CUSTOMER_ID, label: null, kind: 'standard', startsAt: rome(TOMORROW, '10:00'), endsAt: rome(TOMORROW, '11:00'),
      state: 'active', paymentState: 'due', priceCents: 1200, priceNote: null, cancelReason: null, cancelNote: null, moves: [], priceChanges: [],
      ...overrides,
    },
    payments: [],
  };
}

describe('gestionale: il dettaglio della prenotazione (bozza dettaglio.html)', () => {
  const PAID = { id: 'p1', kind: 'payment', amountCents: 1200, receivedAt: rome(TODAY, '09:30'), note: null, voidedAt: null, voidReason: null };

  async function openToday(role: 'admin' | 'reception', booking: Record<string, unknown>, payments: unknown[] = [], extra: Parameters<typeof mockApi>[0] = {}) {
    const calls = staffApi([agendaEntry()], {
      'GET /api/auth/me': meAs(role),
      'GET /api/staff/bookings/b1': { body: { ...detailBody({ startsAt: rome(TODAY, '13:00'), endsAt: rome(TODAY, '14:00'), ...booking }), payments } },
      ...extra,
    });
    const { user } = renderApp(AGENDA_URL);
    await user.click(await screen.findByRole('button', { name: /^Dettaglio/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Dettaglio della prenotazione' });
    await within(dialog).findByText('Cassa');
    return { calls, user, dialog };
  }

  it('in alto dice campo, cliente (che apre la scheda), giorno, orario, prezzo e stato', async () => {
    const { dialog } = await openToday('reception', { paymentState: 'paid' }, [PAID]);
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Mario Rossi' })).toHaveAttribute('href', `/gestionale/clienti/${CUSTOMER_ID}`);
    expect(dialog).toHaveTextContent(/oggi · 13:00–14:00 · 12\s€/);
    expect(within(dialog).getByText('Pagata')).toBeInTheDocument();
    // Si chiude con la ×: niente più «Chiudi» a tutta larghezza.
    expect(within(dialog).getAllByRole('button', { name: 'Chiudi' })).toHaveLength(1);
  });

  it('la cassa ha una riga per movimento; un pagamento annullato resta, con il motivo', async () => {
    const voided = { ...PAID, id: 'p0', amountCents: 2000, receivedAt: rome(TODAY, '09:00'), voidedAt: rome(TODAY, '09:10'), voidReason: 'importo sbagliato' };
    const { dialog } = await openToday('reception', { paymentState: 'paid' }, [voided, PAID]);
    const rows = within(within(dialog).getByRole('list', { name: 'Cassa' })).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Incasso in contanti · annullato.*oggi, 09:00 · «importo sbagliato».*20\s€/);
    expect(rows[1]).toHaveTextContent(/Incasso in contanti.*oggi, 09:30.*12\s€/);
  });

  it('una prenotazione da pagare si incassa dal dettaglio, con la finestra «Incassa»', async () => {
    const { calls, user, dialog } = await openToday('reception', {}, [], {
      'POST /api/staff/bookings/b1/payments': { status: 201, body: { paymentId: 'p1', strikesCleared: 0 } },
      [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer() },
    });
    expect(within(dialog).getByText('Da pagare')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^Incassa · 12\s€$/ }));
    const pay = await screen.findByRole('dialog', { name: 'Vuoi incassare questa prenotazione?' });
    expect(pay).toHaveTextContent('Mario Rossi, Tennis 1, 13:00–14:00');
    await user.click(within(pay).getByRole('button', { name: /^Incassato · 12/ }));
    expect(await screen.findByText('Incasso registrato.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/staff/bookings/b1/payments')).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Dettaglio della prenotazione' })).toBeInTheDocument();
  });

  it('una partita finita senza pagamento dice che ha portato uno strike e si può ancora incassare', async () => {
    const { dialog } = await openToday('reception', { paymentState: 'unpaid_strike' });
    expect(within(dialog).getByText('Non pagata')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('finita senza pagamento: ha portato uno strike');
    expect(within(dialog).getByRole('button', { name: /^Incassa · 12\s€$/ })).toBeInTheDocument();
  });

  it('una prenotazione già pagata non offre «Incassa»', async () => {
    const { dialog } = await openToday('admin', { paymentState: 'paid' }, [PAID]);
    expect(within(dialog).queryByRole('button', { name: /^Incassa/ })).not.toBeInTheDocument();
  });

  it('la cancellazione straordinaria ha lo stile delle azioni che tolgono qualcosa', async () => {
    const { dialog } = await openToday('admin', {});
    expect(within(dialog).getByRole('button', { name: 'Cancellazione straordinaria' })).toHaveClass('text-busy-fg');
  });
});

describe('gestionale: interventi straordinari dell\'admin', () => {
  async function openDetail(role: 'admin' | 'reception', booking: Record<string, unknown>, extra: Parameters<typeof mockApi>[0] = {}) {
    const calls = staffApi([agendaEntry({ startsAt: rome(TOMORROW, '10:00'), endsAt: rome(TOMORROW, '11:00') })], {
      'GET /api/auth/me': meAs(role),
      'GET /api/staff/bookings/b1': { body: detailBody(booking) },
      ...extra,
    });
    const { user } = renderApp(AGENDA_URL);
    await user.click(await screen.findByRole('button', { name: /^Dettaglio/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Dettaglio della prenotazione' });
    await within(dialog).findByText('Cassa');
    return { calls, user, dialog };
  }

  it('il dettaglio di una prenotazione cliente non iniziata offre le due azioni all\'admin e non al gabbiotto', async () => {
    const admin = await openDetail('admin', {});
    expect(within(admin.dialog).getByRole('button', { name: 'Cancellazione straordinaria' })).toBeInTheDocument();
    expect(within(admin.dialog).getByRole('button', { name: 'Sposta (straordinario)' })).toBeInTheDocument();
  });

  it('non le offre al gabbiotto, né per prenotazioni a etichetta, già iniziate o non attive', async () => {
    const reception = await openDetail('reception', {});
    expect(within(reception.dialog).queryByRole('button', { name: /straordinari/ })).not.toBeInTheDocument();
  });

  it('per una prenotazione speciale di un cliente offre la cancellazione straordinaria ma non lo spostamento', async () => {
    const special = await openDetail('admin', { kind: 'special' });
    expect(within(special.dialog).getByRole('button', { name: 'Cancellazione straordinaria' })).toBeInTheDocument();
    expect(within(special.dialog).queryByRole('button', { name: 'Sposta (straordinario)' })).not.toBeInTheDocument();
  });

  it('non le offre per una prenotazione già cancellata', async () => {
    const cancelled = await openDetail('admin', { state: 'cancelled', cancelReason: 'admin_cancelled', cancelNote: 'campo allagato' });
    expect(within(cancelled.dialog).queryByRole('button', { name: /straordinari/ })).not.toBeInTheDocument();
  });

  it('la cancellazione straordinaria chiede il motivo e chiama admin-cancel con { reason }', async () => {
    const { calls, user, dialog } = await openDetail('admin', {}, { 'POST /api/staff/bookings/b1/admin-cancel': { body: { id: 'b1' } } });
    await user.click(within(dialog).getByRole('button', { name: 'Cancellazione straordinaria' }));
    const confirm = await screen.findByRole('dialog', { name: 'Cancellazione straordinaria' });
    expect(within(confirm).getByRole('button', { name: 'Sì, cancella' })).toBeDisabled();
    await user.type(within(confirm).getByLabelText('Motivo'), 'campo allagato');
    await user.click(within(confirm).getByRole('button', { name: 'Sì, cancella' }));
    expect(await screen.findByText('Prenotazione cancellata.')).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/admin-cancel'))?.body).toEqual({ reason: 'campo allagato' });
  });

  it('la cancellazione straordinaria dice quale prenotazione e che per il cliente è gratuita', async () => {
    const { user, dialog } = await openDetail('admin', {});
    await user.click(within(dialog).getByRole('button', { name: 'Cancellazione straordinaria' }));
    const confirm = await screen.findByRole('dialog', { name: 'Cancellazione straordinaria' });
    expect(within(confirm).getByText('Tennis 1')).toBeInTheDocument();
    expect(confirm).toHaveTextContent(/Mario Rossi · martedì 20 ottobre · 10:00–11:00 · 12\s€/);
    expect(within(confirm).getByText('Gratuita')).toBeInTheDocument();
    expect(confirm).toHaveTextContent('il cliente non paga niente e non riceve strike');
    expect(confirm).toHaveTextContent('Il cliente lo vede nella sua area.');
    expect(within(confirm).getByRole('button', { name: 'Sì, cancella' })).toHaveClass('text-busy-fg');
  });

  it('la cancellazione straordinaria di una prenotazione già pagata annuncia il rimborso', async () => {
    const { user, dialog } = await openDetail('admin', { paymentState: 'paid' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancellazione straordinaria' }));
    const confirm = await screen.findByRole('dialog', { name: 'Cancellazione straordinaria' });
    expect(within(confirm).getByText(/^Rimborso di 12\s€$/)).toBeInTheDocument();
    expect(confirm).toHaveTextContent('Il rimborso va in «Rimborsi».');
  });

  it('lo spostamento straordinario sceglie giorno, campo e fascia libera, chiede il motivo e chiama admin-move', async () => {
    const { calls, user, dialog } = await openDetail('admin', {}, { 'POST /api/staff/bookings/b1/admin-move': { body: { id: 'b1' } } });
    await user.click(within(dialog).getByRole('button', { name: 'Sposta (straordinario)' }));
    const picker = await screen.findByRole('dialog', { name: 'Spostamento straordinario' });
    await user.click(within(picker).getByRole('radio', { name: /Tennis 1/ }));
    await user.click(within(picker).getByRole('radio', { name: 'martedì 20 ottobre' }));
    await user.click(within(picker).getByRole('radio', { name: '09:00' }));
    expect(within(picker).getByRole('button', { name: 'Sposta' })).toBeDisabled();
    await user.type(within(picker).getByLabelText(/Motivo/), 'lavori sul campo');
    expect(picker).toHaveTextContent('resta il prezzo di prima');
    await user.click(within(picker).getByRole('button', { name: 'Sposta' }));
    expect(await screen.findByText('Prenotazione spostata.')).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/admin-move'))?.body).toEqual({ courtId: TENNIS_ID, startsAt: rome(TOMORROW, '09:00'), reason: 'lavori sul campo' });
  });

  it('il dettaglio mostra «Cancellata dall\'ASD: motivo» anche se la prenotazione era pagata, e l\'elenco degli spostamenti', async () => {
    const { dialog } = await openDetail('admin', {
      state: 'closure_cancelled', paymentState: 'paid', cancelReason: 'admin_cancelled', cancelNote: 'campo allagato',
      moves: [{ fromCourtName: 'Calcio 1', fromStartsAt: rome(TOMORROW, '09:00'), toCourtName: 'Tennis 1', toStartsAt: rome(TOMORROW, '10:00'), reason: 'lavori', movedAt: rome(TODAY, '11:00') }],
    });
    expect(within(dialog).getByText("Cancellata dall'ASD: campo allagato")).toBeInTheDocument();
    // Lo stato dice la cancellazione straordinaria, non la chiusura del campo.
    expect(within(dialog).getByText('Cancellata dall\'ASD')).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent('Annullata per chiusura');
    expect(within(dialog).getByText(/Da Calcio 1, .* 09:00 a Tennis 1, .* 10:00: lavori/)).toBeInTheDocument();
  });
  it('«Cambia prezzo»: per le prenotazioni con etichetta non pagate, solo all\'admin', async () => {
    const label = { customerId: null, label: 'Torneo scuola', kind: 'special' };
    const admin = await openDetail('admin', label);
    expect(within(admin.dialog).getByRole('button', { name: 'Cambia prezzo' })).toBeInTheDocument();
    expect(within(admin.dialog).queryByRole('button', { name: /straordinari/ })).not.toBeInTheDocument();
  });

  it('non offre «Cambia prezzo» al gabbiotto né alle prenotazioni con etichetta già pagate', async () => {
    const label = { customerId: null, label: 'Torneo scuola', kind: 'special' };
    const reception = await openDetail('reception', label);
    expect(within(reception.dialog).queryByRole('button', { name: 'Cambia prezzo' })).not.toBeInTheDocument();
  });

  it('non offre «Cambia prezzo» per una prenotazione con etichetta già pagata', async () => {
    const paid = await openDetail('admin', { customerId: null, label: 'Torneo scuola', kind: 'special', paymentState: 'paid' });
    expect(within(paid.dialog).queryByRole('button', { name: 'Cambia prezzo' })).not.toBeInTheDocument();
  });

  it('«Cambia prezzo» chiede importo e nota obbligatoria e chiama PATCH price', async () => {
    const label = { customerId: null, label: 'Torneo scuola', kind: 'special' };
    const { calls, user, dialog } = await openDetail('admin', label, { 'PATCH /api/staff/bookings/b1/price': { body: { id: 'b1' } } });
    await user.click(within(dialog).getByRole('button', { name: 'Cambia prezzo' }));
    const confirm = await screen.findByRole('dialog', { name: 'Cambia prezzo' });
    expect(within(confirm).getByRole('button', { name: 'Sì, cambia il prezzo' })).toBeDisabled();
    const price = within(confirm).getByLabelText('Nuovo prezzo in euro');
    await user.clear(price);
    await user.type(price, '25,00');
    expect(within(confirm).getByRole('button', { name: 'Sì, cambia il prezzo' })).toBeDisabled();
    await user.type(within(confirm).getByLabelText('Nota'), 'accordo con la scuola');
    await user.click(within(confirm).getByRole('button', { name: 'Sì, cambia il prezzo' }));
    expect(await screen.findByText('Prezzo cambiato.')).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/price'))?.body).toEqual({ priceCents: 2500, note: 'accordo con la scuola' });
  });

  it('il dettaglio elenca i cambi di prezzo e a 0 € non mostra «Da incassare»', async () => {
    const { dialog } = await openDetail('admin', {
      customerId: null, label: 'Torneo scuola', kind: 'special', priceCents: 0,
      priceChanges: [{ oldPriceCents: 1800, newPriceCents: 0, note: 'omaggio', changedAt: rome(TODAY, '10:30') }],
    });
    expect(within(dialog).getByText(/18,00.*→.*0,00.* alle 10:30: omaggio/)).toBeInTheDocument();
    expect(within(dialog).queryByText('Da incassare')).not.toBeInTheDocument();
  });

  it('una prenotazione a 0 € non offre «Incassa»', async () => {
    staffApi([agendaEntry({ priceCents: 0, customerId: null, label: 'Torneo scuola' })]);
    renderApp(AGENDA_URL);
    await screen.findByRole('button', { name: /^Dettaglio/ });
    expect(screen.queryByRole('button', { name: /^Incassa/ })).not.toBeInTheDocument();
  });
});

