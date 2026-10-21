import { act, cleanup, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AVAILABILITY, CALCIO_ID, INFO, rome, TENNIS2_ID, TODAY } from '../../test/fixtures';
import { meAs, mockApi, renderApp } from '../../test/render';
import { agendaEntry, CUSTOMER_ID } from '../../test/staffFixtures';

function staffApi(agenda: unknown[], extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/auth/me': meAs('reception'),
    'GET /api/public/info': { body: INFO },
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
    expect(labels).toEqual(['Agenda', 'Cerca cliente', 'Nuovo cliente', 'Chiudi campo', 'Non pagate', 'Rimborsi', 'Richieste dei clienti']);
    expect(within(menu).queryByRole('list')).not.toBeInTheDocument();
  });

  it('non mostra le funzioni nascoste (D22): serie, strike manuali, sostituzione tessera, fotocamera', async () => {
    staffApi([]);
    renderApp(AGENDA_URL);
    await screen.findByRole('heading', { level: 2, name: 'lunedì 19 ottobre' });
    expect(screen.queryByText(/serie|ricorrent|strike manual|sostitu|fotocamera|scansion/i)).not.toBeInTheDocument();
  });
});

describe('gestionale: agenda', () => {
  it('mostra un calendario per campo con chi ha prenotato, orario, tessera e stato del pagamento', async () => {
    staffApi([
      agendaEntry(),
      agendaEntry({
        bookingId: 'b2',
        startsAt: rome(TODAY, '09:00'),
        endsAt: rome(TODAY, '10:00'),
        customerId: '44444444-4444-4444-8444-444444444444',
        customerName: 'Anna Bianchi',
        cardNumber: null,
        paymentState: 'paid',
      }),
    ]);
    renderApp(AGENDA_URL);

    const tennis = await screen.findByRole('region', { name: 'Tennis 1' });
    expect(within(tennis).getByRole('heading', { level: 3 })).toHaveTextContent('1 ora');
    expect(screen.getByRole('region', { name: 'Calcio 1' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Tennis 2' })).toBeInTheDocument();
    const list = within(tennis).getByRole('list', { name: 'Prenotazioni di Tennis 1' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);

    const mario = within(list).getByRole('link', { name: 'Mario Rossi' });
    expect(mario).toHaveAttribute('href', `/gestionale/clienti/${CUSTOMER_ID}`);
    const marioBlock = mario.closest('li') as HTMLElement;
    expect(marioBlock).toHaveTextContent('10:00–11:00');
    expect(marioBlock).toHaveTextContent('12,00');
    expect(marioBlock).toHaveTextContent('Tessera ABCDEF1234');
    expect(marioBlock).toHaveTextContent('Da incassare');
    // Blocco alto quanto dura: 10:00–11:00 in una giornata 09:00–22:00.
    expect(parseFloat(marioBlock.style.top)).toBeCloseTo(7.692, 2);
    expect(parseFloat(marioBlock.style.height)).toBeCloseTo(7.692, 2);

    const anna = within(list).getByRole('link', { name: 'Anna Bianchi' }).closest('li') as HTMLElement;
    expect(anna).toHaveTextContent('Pagata');
    // Una prenotazione già pagata non si incassa di nuovo.
    expect(within(anna).queryByRole('button', { name: /^Incassa/ })).not.toBeInTheDocument();
    expect(within(anna).getByRole('button', { name: /^Dettaglio/ })).toBeInTheDocument();
  });

  it('in testa mostra prenotazioni, da incassare e non pagate', async () => {
    staffApi([
      agendaEntry(),
      agendaEntry({ bookingId: 'b2', startsAt: rome(TODAY, '09:00'), endsAt: rome(TODAY, '10:00'), paymentState: 'paid' }),
      agendaEntry({ bookingId: 'b3', courtId: CALCIO_ID, courtName: 'Calcio 1', state: 'late_cancelled', priceCents: 1800 }),
      agendaEntry({ bookingId: 'b4', courtId: TENNIS2_ID, courtName: 'Tennis 2', paymentState: 'unpaid_strike', priceCents: 1500 }),
    ]);
    renderApp(AGENDA_URL);
    await screen.findByRole('region', { name: 'Tennis 1' });
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual(['Prenotazioni', 'Da incassare', 'Non pagate']);
    const values = screen.getAllByRole('definition').map((value) => value.textContent);
    expect(values[0]).toBe('3');
    expect(values[1]).toMatch(/^45,00\s€$/);
    expect(values[2]).toBe('1');
  });

  it('le cancellazioni tardive stanno in un elenco a parte e non nel calendario', async () => {
    staffApi([
      agendaEntry({ state: 'late_cancelled' }),
      agendaEntry({
        bookingId: 'b2',
        customerId: '44444444-4444-4444-8444-444444444444',
        customerName: 'Anna Bianchi',
        cardNumber: null,
        paymentState: 'paid',
      }),
    ]);
    const { user } = renderApp(AGENDA_URL);

    const list = await screen.findByRole('list', { name: 'Prenotazioni di Tennis 1' });
    const inCalendar = within(list).getAllByRole('listitem');
    expect(inCalendar).toHaveLength(1);
    expect(inCalendar[0]).toHaveTextContent('Anna Bianchi');

    expect(screen.getByRole('heading', { level: 3, name: 'Cancellazioni tardive da incassare' })).toBeInTheDocument();
    const late = screen.getByRole('list', { name: 'Cancellazioni tardive da incassare' });
    const lateRows = within(late).getAllByRole('listitem');
    expect(lateRows).toHaveLength(1);
    const row = lateRows[0] as HTMLElement;
    expect(row).toHaveTextContent('Mario Rossi');
    expect(row).toHaveTextContent('Tennis 1');
    expect(row).toHaveTextContent('10:00–11:00');
    expect(row).toHaveTextContent('Cancellata in ritardo');

    await user.click(within(row).getByRole('button', { name: 'Incassa: Mario Rossi, Tennis 1, 10:00–11:00' }));
    expect(await screen.findByRole('dialog', { name: 'Vuoi incassare questa prenotazione?' })).toBeInTheDocument();
  });

  it('senza cancellazioni tardive l\'elenco a parte non c\'è', async () => {
    staffApi([agendaEntry()]);
    renderApp(AGENDA_URL);
    await screen.findByRole('list', { name: 'Prenotazioni di Tennis 1' });
    expect(screen.queryByRole('list', { name: 'Cancellazioni tardive da incassare' })).not.toBeInTheDocument();
  });

  it('Incassa si raggiunge con la tastiera', async () => {
    staffApi([agendaEntry()]);
    const { user } = renderApp(AGENDA_URL);
    const collect = await screen.findByRole('button', { name: 'Incassa: Mario Rossi, Tennis 1, 10:00–11:00' });
    // A riposo le azioni sono trasparenti, ma restano nel DOM e compaiono con il focus.
    const actions = collect.parentElement as HTMLElement;
    expect(actions).toHaveClass('opacity-0', 'group-focus-within:opacity-100', 'group-hover:opacity-100');
    // Invisibili non devono prendere i tocchi; li riprendono quando si vedono.
    expect(actions).toHaveClass(
      'pointer-events-none',
      'group-hover:pointer-events-auto',
      'group-focus-within:pointer-events-auto',
      'group-data-open:pointer-events-auto',
    );
    for (let i = 0; i < 40 && document.activeElement !== collect; i += 1) await user.tab();
    expect(collect).toHaveFocus();
  });

  it('un tocco sul blocco mostra e nasconde le azioni', async () => {
    staffApi([agendaEntry()]);
    const { user } = renderApp(AGENDA_URL);
    const list = await screen.findByRole('list', { name: 'Prenotazioni di Tennis 1' });
    const block = within(list).getByRole('listitem');
    expect(block).not.toHaveAttribute('data-open');
    await user.click(within(block).getByText(/10:00–11:00/));
    expect(block).toHaveAttribute('data-open');
    await user.click(within(block).getByText(/10:00–11:00/));
    expect(block).not.toHaveAttribute('data-open');
  });

  it('nel blocco a riposo il nome sta su una riga e si legge intero quando il blocco si apre', async () => {
    staffApi([agendaEntry()]);
    renderApp(AGENDA_URL);
    const list = await screen.findByRole('list', { name: 'Prenotazioni di Tennis 1' });
    const name = within(list).getByRole('link', { name: 'Mario Rossi' });
    expect(name).toHaveClass('truncate', 'group-hover:whitespace-normal', 'group-focus-within:whitespace-normal', 'group-data-open:whitespace-normal');
  });

  it('oggi segna l\'ora attuale con una linea che si aggiorna ogni minuto e si ferma all\'uscita', async () => {
    // Qui si fingono anche i timer a intervallo, per far scorrere il minuto e contare i timer rimasti dopo lo smontaggio.
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(rome(TODAY, '12:00')) });
    staffApi([agendaEntry()]);
    renderApp(AGENDA_URL);
    await screen.findByRole('list', { name: 'Prenotazioni di Tennis 1' });
    const lines = () => [...document.querySelectorAll<HTMLElement>('[data-now-line]')];
    expect(lines().length).toBeGreaterThan(0);
    for (const line of lines()) expect(line).toHaveAttribute('aria-hidden', 'true');
    // Alle 12:00 la linea è a 3 ore su 13; un minuto dopo si è spostata.
    for (const line of lines()) expect(parseFloat(line.style.top)).toBeCloseTo((3 / 13) * 100, 2);
    act(() => { vi.advanceTimersByTime(60_000); });
    for (const line of lines()) expect(parseFloat(line.style.top)).toBeCloseTo(((3 + 1 / 60) / 13) * 100, 2);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tornando a oggi la linea è subito all\'ora giusta, non a quella dell\'ultima volta', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(rome(TODAY, '12:00')) });
    // Anche domani c'è una prenotazione: il calendario resta montato passando da un giorno all'altro.
    const tomorrow = agendaEntry({ bookingId: 'b-domani', startsAt: rome('2026-10-20', '10:00'), endsAt: rome('2026-10-20', '11:00') });
    staffApi([agendaEntry()], { 'GET /api/staff/agenda?date=2026-10-20': { body: [tomorrow] } });
    const { user } = renderApp(AGENDA_URL);
    await screen.findByRole('list', { name: 'Prenotazioni di Tennis 1' });
    await user.click(screen.getByRole('button', { name: 'Giorno dopo' }));
    await screen.findByRole('heading', { level: 2, name: 'martedì 20 ottobre' });
    expect(document.querySelector('[data-now-line]')).toBeNull();

    // Si torna a oggi due ore dopo, senza che sia scattato il timer del minuto (fermo mentre si guardava domani).
    vi.setSystemTime(new Date(rome(TODAY, '14:00')));
    await user.click(screen.getByRole('button', { name: 'Oggi' }));
    await screen.findByRole('heading', { level: 2, name: 'lunedì 19 ottobre' });
    const lines = [...document.querySelectorAll<HTMLElement>('[data-now-line]')];
    expect(lines.length).toBeGreaterThan(0);
    // Alle 14:00 la linea è a 5 ore su 13.
    for (const line of lines) expect(parseFloat(line.style.top)).toBeCloseTo((5 / 13) * 100, 2);
  });

  it('negli altri giorni la linea dell\'ora attuale non c\'è', async () => {
    staffApi([], {
      'GET /api/staff/agenda?date=2026-10-20': {
        body: [agendaEntry({ startsAt: rome('2026-10-20', '10:00'), endsAt: rome('2026-10-20', '11:00') })],
      },
    });
    renderApp('/gestionale?giorno=2026-10-20');
    await screen.findByRole('list', { name: 'Prenotazioni di Tennis 1' });
    expect(document.querySelector('[data-now-line]')).toBeNull();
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
            id: 'b1', courtId: 'c', customerId: CUSTOMER_ID, startsAt: rome(TODAY, '10:00'), endsAt: rome(TODAY, '11:00'),
            state: 'active', paymentState: 'paid', priceCents: 1200, priceNote: null,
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
});
