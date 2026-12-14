import { FEATURES } from '@palle/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, rome, TODAY } from '../../test/fixtures';
import { meAs, featuresOn, mockApi, renderApp } from '../../test/render';
import { agendaEntry, CUSTOMER_ID } from '../../test/staffFixtures';

function staffApi(agenda: unknown[], extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/public/features': featuresOn(...FEATURES),
    'GET /api/auth/me': meAs('reception'),
    [`GET /api/staff/agenda?date=${TODAY}`]: { body: agenda },
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    ...extra,
  });
}

const AGENDA_URL = `/gestionale?giorno=${TODAY}`;

describe('gestionale: menu', () => {
  it('ha un menu laterale piatto con le sole voci della reception', async () => {
    staffApi([]);
    renderApp(AGENDA_URL);
    const menu = await screen.findByRole('navigation', { name: 'Menu del gestionale' });
    const labels = within(menu)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(labels).toEqual(['Agenda', 'Cerca cliente', 'Nuovo cliente', 'Evento speciale', 'Chiudi campo', 'Non pagate', 'Rimborsi', 'Richieste dei clienti']);
    expect(within(menu).queryByRole('list')).not.toBeInTheDocument();
  });

  it('non mostra le funzioni nascoste (D22): serie, strike manuali, sostituzione tessera, fotocamera', async () => {
    staffApi([]);
    renderApp(AGENDA_URL);
    await screen.findByRole('heading', { name: 'Agenda del giorno' });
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

    const table = await screen.findByRole('table', { name: /Prenotazioni di lunedì 19 ottobre/ });
    expect(within(table).getByRole('columnheader', { name: 'Tennis 1' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Calcio 1' })).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: '10:00' })).toBeInTheDocument();

    const mario = within(table).getByRole('link', { name: 'Mario Rossi' });
    expect(mario).toHaveAttribute('href', `/gestionale/clienti/${CUSTOMER_ID}`);
    const marioCell = mario.closest('td');
    expect(marioCell).toHaveTextContent('Tessera ABCDEF1234');
    expect(marioCell).toHaveTextContent('Da incassare');

    const event = within(table).getByText('Torneo di tennis').closest('td');
    expect(event).toHaveTextContent('Pagata');
    // Un evento già pagato non si incassa di nuovo.
    expect(within(event as HTMLElement).queryByRole('button', { name: /^Incassa/ })).not.toBeInTheDocument();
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
    await user.click(screen.getByRole('button', { name: 'Giorno dopo' }));
    expect(await screen.findByText('martedì 20 ottobre')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?giorno=2026-10-20');
    expect(calls.some((c) => c.path === '/api/staff/agenda?date=2026-10-20')).toBe(true);
  });

  it('«Incassa» chiede conferma e poi chiama l\'incasso della prenotazione', async () => {
    const calls = staffApi([agendaEntry()], {
      'POST /api/staff/bookings/b1/payments': { status: 201, body: { paymentId: 'p1', strikesCleared: 0 } },
    });
    const { user } = renderApp(AGENDA_URL);
    await user.click(await screen.findByRole('button', { name: /^Incassa/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi incassare questa prenotazione?' });
    expect(dialog).toHaveTextContent('Mario Rossi, Tennis 1, 10:00–11:00');
    expect(dialog).toHaveTextContent(/Da incassare: 12,00/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Sì, incassa' }));
    expect(await screen.findByText('Incasso registrato.')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/api/staff/bookings/b1/payments');
    expect(post?.headers.get('x-csrf-token')).toBe('csrf-1');
    expect(post?.body).toBeUndefined();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('«No, torna indietro» chiude la conferma senza incassare', async () => {
    const calls = staffApi([agendaEntry()]);
    const { user } = renderApp(AGENDA_URL);
    await user.click(await screen.findByRole('button', { name: /^Incassa/ }));
    await user.click(await screen.findByRole('button', { name: 'No, torna indietro' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('se l\'incasso non è possibile lo dice in parole semplici, senza codici', async () => {
    staffApi([agendaEntry()], {
      'POST /api/staff/bookings/b1/payments': { status: 409, body: { error: { code: 'PAYMENT_NOT_DUE' } } },
    });
    const { user } = renderApp(AGENDA_URL);
    await user.click(await screen.findByRole('button', { name: /^Incassa/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, incassa' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Per questa prenotazione non c\'è nulla da incassare.');
    expect(dialog).not.toHaveTextContent('PAYMENT_NOT_DUE');
  });

  it('«Dettaglio» apre i dati della prenotazione con i movimenti di cassa', async () => {
    staffApi([agendaEntry({ paymentState: 'paid' })], {
      'GET /api/staff/bookings/b1': {
        body: {
          booking: {
            id: 'b1', courtId: 'c', customerId: CUSTOMER_ID, label: null, kind: 'standard', startsAt: rome(TODAY, '10:00'), endsAt: rome(TODAY, '11:00'),
            state: 'active', paymentState: 'paid', priceCents: 1200, priceNote: null, cancelReason: null,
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
    expect(await within(dialog).findByText(/Incasso 12,00/)).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Tennis 1');
    expect(dialog).toHaveTextContent('Pagata');
  });

  it('il dettaglio di una prenotazione cancellata dal blocco per strike ne mostra il motivo', async () => {
    staffApi([agendaEntry()], {
      'GET /api/staff/bookings/b1': {
        body: {
          booking: {
            id: 'b1', courtId: 'c', customerId: CUSTOMER_ID, label: null, kind: 'standard', startsAt: rome(TODAY, '10:00'), endsAt: rome(TODAY, '11:00'),
            state: 'cancelled', paymentState: 'none', priceCents: 1200, priceNote: null, cancelReason: 'strike_blocked',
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
