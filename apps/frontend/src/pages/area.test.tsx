import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, bookingView, CARD_VALIDITY, INFO, rome, STATUS_OK, TENNIS_ID, TODAY, TOMORROW } from '../test/fixtures';
import { meAs, mockApi, renderApp } from '../test/render';

function areaApi(upcoming: unknown[], extra: Parameters<typeof mockApi>[0] = {}, status: unknown = STATUS_OK) {
  return mockApi({
    'GET /api/auth/me': meAs('customer'),
    'GET /api/me/bookings?scope=upcoming': { body: upcoming },
    'GET /api/me/bookings?scope=past': { body: [] },
    'GET /api/me/status': { body: status },
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    'GET /api/public/info': { body: INFO },
    ...extra,
  });
}

describe('area cliente: prenotazioni', () => {
  it('elenca le prossime prenotazioni con campo, giorno, ora, prezzo e stato in parole', async () => {
    areaApi([bookingView()]);
    renderApp('/area');
    const list = await screen.findByRole('list', { name: 'Prossime prenotazioni' });
    const item = within(list).getByRole('listitem');
    expect(item).toHaveTextContent('Tennis 1');
    expect(item).toHaveTextContent(/martedì 20 ottobre/);
    expect(item).toHaveTextContent('10:00–11:00');
    expect(item).toHaveTextContent(/12 €/);
    expect(item).toHaveTextContent('Da pagare al gabbiotto');
    expect(await screen.findByText('Non hai prenotazioni passate.')).toBeInTheDocument();
  });

  it('per una prenotazione già finita o non più modificabile non offre né Cancella né Sposta', async () => {
    areaApi([
      bookingView({ id: 'b-paid', paymentState: 'paid', cancellation: 'free' }),
      bookingView({ id: 'b-now', cancellation: 'not_allowed' }),
      bookingView({ id: 'b-old', state: 'cancelled', paymentState: 'none', cancellation: 'not_allowed' }),
    ]);
    renderApp('/area');
    await screen.findByRole('list', { name: 'Prossime prenotazioni' });
    expect(screen.queryByRole('button', { name: /^Cancella/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Sposta/ })).not.toBeInTheDocument();
    expect(screen.getByText('Cancellata')).toBeInTheDocument();
  });

  it('la prenotazione cancellata dal blocco per strike lo spiega', async () => {
    areaApi([bookingView({ state: 'cancelled', paymentState: 'none', cancellation: 'not_allowed', cancelReason: 'strike_blocked' })]);
    renderApp('/area');
    const list = await screen.findByRole('list', { name: 'Prossime prenotazioni' });
    expect(within(list).getByRole('listitem')).toHaveTextContent('Cancellata: con 2 strike non puoi prenotare');
  });

  it('in inglese la prenotazione cancellata dal blocco per strike lo spiega', async () => {
    areaApi([bookingView({ state: 'cancelled', paymentState: 'none', cancellation: 'not_allowed', cancelReason: 'strike_blocked' })], {
      'GET /api/auth/me': { body: { user: { id: 'u1', role: 'customer', mustChangePassword: false, privacyPending: false, locale: 'en' }, csrfToken: 'csrf-1' } },
    });
    renderApp('/area');
    const list = await screen.findByRole('list', { name: 'Upcoming bookings' });
    expect(within(list).getByRole('listitem')).toHaveTextContent("Cancelled: with 2 strikes you can't book");
  });

  it('la prenotazione cancellata dall\'ASD lo dice con il motivo, anche se era già pagata', async () => {
    areaApi([bookingView({ state: 'closure_cancelled', paymentState: 'paid', cancellation: 'not_allowed', startsAt: rome(TODAY, '18:00'), endsAt: rome(TODAY, '19:00'), cancelReason: 'admin_cancelled', adminNote: 'campo allagato' })]);
    renderApp('/area');
    const list = await screen.findByRole('list', { name: 'Prossime prenotazioni' });
    expect(within(list).getByRole('listitem')).toHaveTextContent("Tennis 1 del 19/10/2026 alle 18:00 cancellata dall'ASD: campo allagato");
  });

  it('la prenotazione spostata dall\'ASD mostra il motivo e la posizione di prima, e si cancella gratis', async () => {
    areaApi([bookingView({ adminMove: { reason: 'lavori', fromCourtName: 'Calcio 1', fromStartsAt: rome(TOMORROW, '09:00') } })]);
    renderApp('/area');
    const list = await screen.findByRole('list', { name: 'Prossime prenotazioni' });
    const item = within(list).getByRole('listitem');
    expect(item).toHaveTextContent("Spostata dall'ASD: lavori (prima: Calcio 1 il 20/10/2026 alle 09:00)");
    expect(within(item).getByRole('button', { name: /^Cancella/ })).toBeInTheDocument();
  });

  it('la prenotazione spostata dall\'ASD a meno di 2 ore dall\'inizio si cancella gratis ma non si sposta più', async () => {
    areaApi([bookingView({
      startsAt: rome(TODAY, '13:00'), endsAt: rome(TODAY, '14:00'), cancellation: 'free',
      adminMove: { reason: 'lavori', fromCourtName: 'Calcio 1', fromStartsAt: rome(TODAY, '18:00') },
    })]);
    renderApp('/area');
    const item = within(await screen.findByRole('list', { name: 'Prossime prenotazioni' })).getByRole('listitem');
    expect(within(item).getByRole('button', { name: /^Cancella/ })).toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: /^Sposta/ })).not.toBeInTheDocument();
  });

  it('una prenotazione da 0 € non dice «Da pagare al gabbiotto»', async () => {
    areaApi([bookingView({ priceCents: 0 })]);
    renderApp('/area');
    const item = within(await screen.findByRole('list', { name: 'Prossime prenotazioni' })).getByRole('listitem');
    expect(item).not.toHaveTextContent('Da pagare');
  });

  it('spiega che la cancellazione gratuita non costa nulla e la esegue dopo la conferma', async () => {
    const calls = areaApi([bookingView()], {
      'POST /api/me/bookings/b1/cancel': { body: { booking: { id: 'b1' }, kind: 'free' } },
    });
    const { user } = renderApp('/area');
    await user.click(await screen.findByRole('button', { name: /^Cancella/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi cancellare questa prenotazione?' });
    expect(within(dialog).getByText('La cancellazione è gratuita: non devi pagare nulla.')).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent('comunque dovuto');
    expect(calls.some((c) => c.path.endsWith('/cancel'))).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Sì, cancella' }));
    expect(await screen.findByText('Prenotazione cancellata.')).toBeInTheDocument();
    const post = calls.find((c) => c.path === '/api/me/bookings/b1/cancel');
    expect(post?.method).toBe('POST');
    expect(post?.headers.get('x-csrf-token')).toBe('csrf-1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('spiega che la cancellazione tardiva lascia l\'importo comunque dovuto', async () => {
    const calls = areaApi([bookingView({ cancellation: 'late' })], {
      'POST /api/me/bookings/b1/cancel': { body: { booking: { id: 'b1' }, kind: 'late' } },
    });
    const { user } = renderApp('/area');
    await user.click(await screen.findByRole('button', { name: /^Cancella/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi cancellare questa prenotazione?' });
    expect(dialog).toHaveTextContent(/tardiva/);
    expect(dialog).toHaveTextContent(/l'importo \(12,00.*\) è comunque dovuto e si paga al gabbiotto/);
    expect(dialog).not.toHaveTextContent('non devi pagare nulla');
    // La prenotazione tardiva non si può spostare.
    expect(screen.queryByRole('button', { name: /^Sposta/ })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Sì, cancella' }));
    expect(await screen.findByText(/L'importo di 12,00.* è comunque dovuto/)).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/api/me/bookings/b1/cancel')).toBe(true);
  });

  it('"No, tienila" chiude la finestra senza cancellare', async () => {
    const calls = areaApi([bookingView()]);
    const { user } = renderApp('/area');
    await user.click(await screen.findByRole('button', { name: /^Cancella/ }));
    await user.click(await screen.findByRole('button', { name: 'No, tienila' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('sposta nella finestra a passi: si apre su campo e giorno di adesso, mostra «Adesso» e «Diventa»', async () => {
    const calls = areaApi([bookingView()], {
      'POST /api/me/bookings/b1/modify': { body: { id: 'b2' } },
    });
    const { user } = renderApp('/area');
    await user.click(await screen.findByRole('button', { name: /^Sposta/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Sposta la prenotazione' });
    expect(within(dialog).getByRole('radio', { name: /Tennis 1/ })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByRole('radio', { name: 'martedì 20 ottobre' })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByRole('button', { name: 'Sposta qui' })).toBeDisabled();
    // Oggi alle 10 il tennis è occupato: quell'inizio non c'è.
    await user.click(within(dialog).getByRole('radio', { name: 'lunedì 19 ottobre' }));
    expect(within(dialog).queryByRole('radio', { name: '10:00' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: 'martedì 20 ottobre' }));
    await user.click(within(dialog).getByRole('radio', { name: '09:15' }));
    expect(dialog).toHaveTextContent('Diventa');
    expect(dialog).toHaveTextContent('09:15–10:15');
    expect(calls.some((c) => c.path.endsWith('/modify'))).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Sposta qui' }));

    expect(await screen.findByText('Prenotazione spostata.')).toBeInTheDocument();
    const post = calls.find((c) => c.path === '/api/me/bookings/b1/modify');
    expect(post?.body).toEqual({ courtId: TENNIS_ID, startsAt: rome(TOMORROW, '09:15') });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('la finestra di spostamento si chiude con la X e con un clic sullo sfondo', async () => {
    areaApi([bookingView()]);
    const { user } = renderApp('/area');
    await user.click(await screen.findByRole('button', { name: /^Sposta/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Chiudi' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Sposta/ }));
    await screen.findByRole('dialog');
    await user.click(screen.getByTestId('modal-backdrop'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('area cliente: stato', () => {
  it('con tessera attiva, nessuno strike e nessun debito lo dice in parole semplici', async () => {
    areaApi([]);
    renderApp('/area');
    expect(await screen.findByText('N. ABCDEF1234')).toBeInTheDocument();
    expect(screen.getByText('Attiva: puoi prenotare')).toBeInTheDocument();
    expect(screen.getByText('Nessuno strike. Con 2 strike la tessera si blocca.')).toBeInTheDocument();
    expect(screen.getByText('Nessun debito. Le partite si pagano in contanti al gabbiotto.')).toBeInTheDocument();
  });

  it('mostra tessera da attivare, strike attivi e debito da pagare al gabbiotto', async () => {
    areaApi([], {}, {
      ...STATUS_OK,
      card: { id: 'c1', number: 'ABCDEF1234', status: 'pending', blockReason: null },
      activeStrikes: [{ id: 's1', kind: 'automatic', reason: null, bookingId: 'b9', createdAt: rome(TOMORROW, '10:00') }],
      eligibility: { eligible: false, reason: 'CARD_NOT_ACTIVE' },
      openDebt: { fineCents: 1200, lateCancellationCents: 6000, totalCents: 7200, bookingIds: ['b9', 'b8'] },
    });
    renderApp('/area');
    expect(await screen.findByText('La tua tessera non è ancora attiva: passa al gabbiotto.')).toBeInTheDocument();
    expect(screen.getByText('1 strike su 2: al secondo la tessera si blocca.')).toBeInTheDocument();
    expect(screen.getByText('72 €')).toBeInTheDocument();
    expect(screen.getByText(/Prenotazioni non pagate: 12,00/)).toBeInTheDocument();
    expect(screen.queryByText('Attiva: puoi prenotare')).not.toBeInTheDocument();
  });
});

describe('area cliente: avviso di pagamento', () => {
  it('con l\'avviso dell\'admin mostra in evidenza importo, prenotazioni e avvertenza; senza avviso non c\'è', async () => {
    areaApi([], {}, {
      ...STATUS_OK,
      openDebt: { fineCents: 1200, lateCancellationCents: 6000, totalCents: 7200, bookingIds: ['b9'] },
      paymentReminder: {
        remindedAt: rome(TODAY, '09:00'),
        totalCents: 7200,
        bookings: [{ id: 'b9', courtName: 'Tennis 1', startsAt: rome(TODAY, '10:00'), priceCents: 1200 }],
      },
    });
    renderApp('/area');
    const box = await screen.findByText('Hai 72,00 € da pagare al gabbiotto:');
    const notice = box.closest('section');
    expect(notice).toHaveTextContent('Tennis 1, lunedì 19 ottobre, 10:00');
    expect(notice).toHaveTextContent('Con 2 strike non potrai più prenotare.');
    await screen.findByText('72 €');
    expect(screen.getAllByText('Hai 72,00 € da pagare al gabbiotto:')).toHaveLength(1);
  });

  it('senza avviso il riquadro non compare', async () => {
    areaApi([]);
    renderApp('/area');
    expect(await screen.findByText('Nessun debito. Le partite si pagano in contanti al gabbiotto.')).toBeInTheDocument();
    expect(screen.queryByText(/da pagare al gabbiotto:/)).not.toBeInTheDocument();
  });
});

describe('area cliente: profilo', () => {
  it('modifica solo i dati cambiati e conferma il salvataggio', async () => {
    const calls = areaApi([], { 'PATCH /api/me/profile': { status: 204 } });
    const { user } = renderApp('/profilo');
    expect(await screen.findByLabelText('Nome')).toHaveValue('Mario');
    expect(screen.getByLabelText('Data di nascita')).toHaveValue('1990-05-17');

    await user.click(screen.getByRole('button', { name: 'Salva le modifiche' }));
    expect(await screen.findByText('Non hai cambiato nulla.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);

    await user.clear(screen.getByLabelText('Telefono'));
    await user.type(screen.getByLabelText('Telefono'), '+390123456789');
    await user.click(screen.getByRole('button', { name: 'Salva le modifiche' }));

    expect(await screen.findByText('Dati salvati.')).toBeInTheDocument();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe('/api/me/profile');
    expect(patch?.body).toEqual({ phone: '+390123456789' });
    expect(patch?.headers.get('x-csrf-token')).toBe('csrf-1');
  });

  it('segnala un dato non valido e offre il cambio password', async () => {
    const calls = areaApi([], { 'PATCH /api/me/profile': { status: 204 } });
    const { user } = renderApp('/profilo');
    await user.clear(await screen.findByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'non-un-indirizzo');
    await user.click(screen.getByRole('button', { name: 'Salva le modifiche' }));

    expect(await screen.findByText('Controlla questo campo.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect(screen.getByRole('link', { name: 'Cambia password' })).toHaveAttribute('href', '/cambia-password');
  });
});

describe('area cliente: scadenza della tessera', () => {
  const card = (overrides: Record<string, unknown>) => ({ ...STATUS_OK, card: { ...STATUS_OK.card, ...CARD_VALIDITY, ...overrides } });

  it('mostra numero della tessera e «Valida fino al 13/12/2027»', async () => {
    areaApi([]);
    renderApp('/area');
    expect(await screen.findByText('N. ABCDEF1234')).toBeInTheDocument();
    expect(screen.getByText('Valida fino al 13/12/2027')).toBeInTheDocument();
    expect(screen.queryByText(/scade il/)).not.toBeInTheDocument();
  });

  it('a 30 giorni dalla scadenza mostra l\'avviso di rinnovo', async () => {
    areaApi([], {}, card({ expiresSoon: true }));
    renderApp('/area');
    expect(await screen.findByText('La tua tessera scade il 13/12/2027: rinnovala al gabbiotto.')).toBeInTheDocument();
  });

  it('con tessera scaduta mostra il messaggio e non può prenotare', async () => {
    areaApi([], {}, { ...card({ expired: true }), eligibility: { eligible: false, reason: 'CARD_EXPIRED' } });
    renderApp('/area');
    expect(await screen.findByText('Tessera scaduta il 13/12/2027: rinnovala al gabbiotto per prenotare.')).toBeInTheDocument();
    expect(screen.getByText('Non puoi prenotare: la tessera è scaduta.')).toBeInTheDocument();
    expect(screen.queryByText('Valida fino al 13/12/2027')).not.toBeInTheDocument();
  });
});
