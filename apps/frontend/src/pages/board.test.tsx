import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { AVAILABILITY, CALCIO_ID, INFO, rome, type SlotStatus, TENNIS_ID, TENNIS2_ID, TODAY, TOMORROW } from '../test/fixtures';
import { ME_ANONYMOUS, meAs, mockApi, renderApp } from '../test/render';

const PUBLIC = {
  'GET /api/public/availability?days=15': { body: AVAILABILITY },
  'GET /api/public/info': { body: INFO },
};

const BOOKED = {
  id: 'b-new',
  courtId: TENNIS_ID,
  customerId: 'u1',
  startsAt: rome(TOMORROW, '09:00'),
  endsAt: rome(TOMORROW, '10:00'),
  state: 'active',
  paymentState: 'due',
  priceCents: 1200,
  priceNote: null,
};

/** La sezione di uno sport, trovata dal suo titolo. */
function sportSection(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

/**
 * Fine di un'animazione CSS. jsdom non ha `AnimationEvent`, quindi React ascolta il nome con prefisso
 * (`webkitAnimationEnd`); il browser usa `animationend`. Si mandano entrambi.
 */
function endAnimation(element: HTMLElement) {
  fireEvent.animationEnd(element);
  fireEvent(element, new Event('webkitAnimationEnd', { bubbles: true }));
}

/** Domani alle 10:00: a quell'ora entrambi i campi da tennis sono liberi. */
const AT_10 = rome(TOMORROW, '10:00');

/** Domani alle 09:00: Tennis 2 è prenotato, quindi c'è un solo campo da tennis libero. */
const AT_9 = rome(TOMORROW, '09:00');

interface CourtChange {
  priceCents?: number;
  /** La fascia di domani alle 10:00 prenotata. */
  bookedAt10?: boolean;
  /** Stati nuovi per fascia, per istante di inizio. */
  slots?: Record<string, SlotStatus>;
}

/** La disponibilità di prova con alcuni campi cambiati: un prezzo nuovo e/o fasce con un altro stato. */
function availabilityWith(changes: Record<string, CourtChange>) {
  return {
    courts: AVAILABILITY.courts.map((court) => {
      const change = changes[court.courtId];
      if (!change) return court;
      const statuses: Record<string, SlotStatus> = { ...(change.bookedAt10 ? { [AT_10]: 'booked' } : {}), ...change.slots };
      return {
        ...court,
        priceCents: change.priceCents ?? court.priceCents,
        days: court.days.map((day) => ({
          ...day,
          slots: day.slots.map((s) => {
            const status = statuses[s.startsAt];
            return status ? { ...s, status } : s;
          }),
        })),
      };
    }),
  };
}

/** Le informazioni pubbliche con alcuni campi cambiati (prezzo, attivo). */
function infoWith(changes: Record<string, { priceCents?: number; active?: boolean }>) {
  return { ...INFO, courts: INFO.courts.map((court) => ({ ...court, ...changes[court.courtId] })) };
}

/** Il cliente torna sulla scheda: la bacheca ricarica la disponibilità (`refetchOnWindowFocus`). */
function backToTab() {
  fireEvent(window, new Event('visibilitychange'));
}

/** La riga (`<li>`) di un orario dentro la sezione di uno sport. */
function rowAt(section: HTMLElement, time: string): HTMLElement {
  const row = within(section).getByText(time).closest('li');
  if (!row) throw new Error(`riga ${time} non trovata`);
  return row;
}

describe('bacheca', () => {
  it('mostra per ogni sport gli orari con lo stato scritto', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const tennis = await screen.findByRole('region', { name: 'Tennis' });
    expect(within(tennis).getByRole('heading', { level: 2, name: 'Tennis' })).toBeInTheDocument();
    expect(tennis).toHaveTextContent(/12,00/);

    expect(within(tennis).getByRole('button', { name: 'Tennis, 12:00: 2 campi liberi' })).toHaveTextContent('2 campi liberi');
    const booked = rowAt(tennis, '10:00');
    expect(within(booked).queryByRole('button')).not.toBeInTheDocument();
    expect(within(booked).getByText('Prenotato')).toBeInTheDocument();
    // Attenuata con un colore che resta leggibile (AA), non con l'opacità.
    expect(booked.firstElementChild).toHaveClass('border-dashed', 'text-brand/75');
    expect(booked.firstElementChild?.className).not.toMatch(/opacity/);
    expect(within(booked).getByText('Prenotato')).toHaveClass('bg-line/5');
    expect(within(rowAt(tennis, '11:00')).getByText('Chiuso')).toBeInTheDocument();
    // Le fasce passate non compaiono.
    expect(within(tennis).queryByText('09:00')).not.toBeInTheDocument();
    expect(within(tennis).getAllByRole('listitem')).toHaveLength(3);

    const calcio = sportSection('Calcio');
    expect(calcio).toHaveTextContent(/60,00/);
    expect(within(calcio).getByRole('button', { name: 'Calcio, 10:30: Libero' })).toHaveTextContent('Libero');
    expect(within(calcio).queryByText('09:00')).not.toBeInTheDocument();
  });

  it('sul telefono si sceglie lo sport', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    const { user, router } = renderApp('/');
    const group = await screen.findByRole('group', { name: 'Scegli lo sport' });
    expect(group).toHaveClass('md:hidden');
    const calcio = within(group).getByRole('button', { name: 'Calcio' });
    const tennis = within(group).getByRole('button', { name: 'Tennis' });
    // All'inizio è scelto il primo sport presente: sotto md si vede solo la sua colonna.
    expect(calcio).toHaveAttribute('aria-pressed', 'true');
    expect(tennis).toHaveAttribute('aria-pressed', 'false');
    expect(sportSection('Tennis')).toHaveClass('hidden', 'md:flex');
    expect(sportSection('Calcio')).not.toHaveClass('hidden');

    await user.click(tennis);
    expect(tennis).toHaveAttribute('aria-pressed', 'true');
    expect(calcio).toHaveAttribute('aria-pressed', 'false');
    expect(router.state.location.search).toContain('sport=tennis');
    expect(sportSection('Calcio')).toHaveClass('hidden', 'md:flex');
    expect(sportSection('Tennis')).not.toHaveClass('hidden');

    // Cambiando giorno lo sport scelto resta.
    await user.click(screen.getByRole('button', { name: /20 ott/ }));
    expect(router.state.location.search).toContain(`day=${TOMORROW}`);
    expect(router.state.location.search).toContain('sport=tennis');
    expect(within(group).getByRole('button', { name: 'Tennis' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('da md gli sport stanno su una riga sola e, se non ci stanno, si scorre in orizzontale', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const columns = (await screen.findByRole('region', { name: 'Tennis' })).parentElement;
    expect(columns).toHaveClass('md:grid', 'md:grid-flow-col', 'md:auto-cols-[minmax(14rem,1fr)]', 'md:overflow-x-auto');
    expect(columns?.className).not.toMatch(/auto-fit|grid-cols/);
  });

  it('cambia giorno con i pulsanti', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    const { user } = renderApp('/');
    await screen.findByRole('region', { name: 'Tennis' });
    expect(screen.getByRole('button', { name: /Oggi/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /20 ott/ }));
    const tennis = sportSection('Tennis');
    expect(within(tennis).getByRole('button', { name: 'Tennis, 09:00: 1 campo libero' })).toBeInTheDocument();
    expect(within(tennis).getByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' })).toBeInTheDocument();
    expect(within(sportSection('Calcio')).getAllByRole('button')).toHaveLength(2);
  });

  it('Prezzi e informazioni mostra una scheda per sport e le regole in breve', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const info = await screen.findByRole('region', { name: 'Prezzi e informazioni' });
    const cards = within(info).getAllByRole('listitem').filter((li) => li.dataset.sport);
    expect(cards.map((c) => c.dataset.sport)).toEqual(['calcio', 'tennis']);
    expect(info).toHaveTextContent('Tennis');
    expect(info).toHaveTextContent('2 campi · 1 ora');
    expect(info).toHaveTextContent('12,00 €');
    expect(info).toHaveTextContent('Calcio');
    expect(info).toHaveTextContent('1 campo · 90 minuti');
    expect(info).toHaveTextContent('60,00 €');
    expect(info).toHaveTextContent('Aperto dalle 09:00 alle 22:00.');
    expect(info).toHaveTextContent('Prenoti fino a 14 giorni prima');
    expect(info).toHaveTextContent('Cancellazione gratuita fino a 2 ore prima');
    expect(info).toHaveTextContent('Si paga in contanti alla reception, prima di giocare');
  });

  it('senza testo della struttura non mostra frasi segnaposto', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    await screen.findByRole('region', { name: 'Prezzi e informazioni' });
    expect(screen.queryByText(/saranno presto disponibili/)).toBeNull();
  });

  it('il testo della struttura compare sotto, se esiste', async () => {
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      ...PUBLIC,
      'GET /api/public/info': { body: { ...INFO, facilityInfo: { it: 'Parcheggio gratuito.' } } },
    });
    renderApp('/');
    expect(await screen.findByText('Parcheggio gratuito.')).toBeInTheDocument();
  });

  it('con prezzi diversi nello stesso sport mostra da X €', async () => {
    const courts = INFO.courts.map((court) => (court.courtId === TENNIS2_ID ? { ...court, priceCents: 1500 } : court));
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC, 'GET /api/public/info': { body: { ...INFO, courts } } });
    renderApp('/');
    const info = await screen.findByRole('region', { name: 'Prezzi e informazioni' });
    expect(info).toHaveTextContent('da 12,00 €');
    expect(info).not.toHaveTextContent('15,00 €');
  });

  it('uno sport con tutti i campi non attivi non compare', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC, 'GET /api/public/info': { body: infoWith({ [CALCIO_ID]: { active: false } }) } });
    renderApp('/');
    const info = await screen.findByRole('region', { name: 'Prezzi e informazioni' });
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Calcio' })).not.toBeInTheDocument(); });
    expect(sportSection('Tennis')).toBeInTheDocument();
    // Resta un solo sport: niente pulsanti per sceglierlo, e nessun pulsante «Calcio».
    expect(screen.queryByRole('group', { name: 'Scegli lo sport' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Calcio' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Calcio, / })).not.toBeInTheDocument();
    expect(info).not.toHaveTextContent('Calcio');
  });

  it('in uno sport con un campo non attivo, il campo e il suo prezzo non contano', async () => {
    const cheaper = availabilityWith({ [TENNIS2_ID]: { priceCents: 900 } });
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'GET /api/public/availability?days=15': { body: cheaper },
      'GET /api/public/info': { body: infoWith({ [TENNIS2_ID]: { active: false, priceCents: 900 } }) },
    });
    renderApp('/');
    const info = await screen.findByRole('region', { name: 'Prezzi e informazioni' });
    const tennis = sportSection('Tennis');
    // Il prezzo è quello dell'unico campo attivo, senza «da».
    await waitFor(() => { expect(tennis).toHaveTextContent('12,00 € · 1 ora'); });
    expect(tennis).not.toHaveTextContent(/9,00/);
    expect(tennis).not.toHaveTextContent(/da 12,00/);
    expect(within(tennis).getByRole('button', { name: 'Tennis, 12:00: Libero' })).toBeInTheDocument();
    expect(info).toHaveTextContent('1 campo · 1 ora');
    expect(info).not.toHaveTextContent(/9,00/);
  });

  it('nessun testo sotto i 18 px', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    await screen.findByRole('region', { name: 'Tennis' });
    // La gerarchia si fa con peso e colore: nessuna classe di testo più piccola della base (18 px).
    expect(document.body.querySelector('[class*="text-sm"], [class*="text-xs"]')).toBeNull();
  });

  it('le righe entrano sfalsate di 15 ms l\'una', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const tennis = await screen.findByRole('region', { name: 'Tennis' });
    const rows = within(tennis).getAllByRole('listitem');
    for (const row of rows) expect(row).toHaveClass('animate-fade-up');
    expect(rows.map((row) => row.style.getPropertyValue('--stagger'))).toEqual(['0', '15', '30']);

    // Finito l'ingresso dell'ultima riga l'animazione si toglie: le colonne che passano da nascoste a visibili
    // (cambio di larghezza oltre md) non rifanno l'ingresso e non restano sbiadite.
    const [first, , last] = rows;
    if (!first || !last) throw new Error('righe mancanti');
    endAnimation(first);
    expect(first).toHaveClass('animate-fade-up');
    endAnimation(last);
    for (const row of within(tennis).getAllByRole('listitem')) {
      expect(row).not.toHaveClass('animate-fade-up');
      expect(row.style.getPropertyValue('--stagger')).toBe('');
    }
  });

  it('senza campi di uno sport conosciuto dice che non ci sono campi', async () => {
    const unknown = { courts: AVAILABILITY.courts.map((court) => ({ ...court, sport: 'padel' })) };
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'GET /api/public/availability?days=15': { body: unknown },
      'GET /api/public/info': { body: INFO },
    });
    renderApp('/');
    expect(await screen.findByText('Al momento non ci sono campi da mostrare.')).toBeInTheDocument();
  });

  it('da anonimo, toccando un orario libero porta all\'accesso e poi torna alla conferma dello stesso sport, ora e campo', async () => {
    const calls = mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/login': meAs('customer'),
      ...PUBLIC,
    });
    const { user, router } = renderApp('/');
    await screen.findByRole('region', { name: 'Tennis' });
    await user.click(screen.getByRole('button', { name: /20 ott/ }));
    await user.click(screen.getByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));

    expect(await screen.findByRole('heading', { name: 'Accedi', level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accedi');
    const { from } = router.state.location.state as { from: string };
    expect(from).toContain('sport=tennis');
    expect(from).toContain(`court=${TENNIS_ID}`);
    expect(from).toContain('start=');

    await user.type(screen.getByLabelText('Email o nome utente'), 'mario@example.com');
    await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toContain(`day=${TOMORROW}`);
    expect(router.state.location.search).toContain('sport=tennis');
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(dialog).getByText('10:00–11:00')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/bookings')).toBe(false);
  });

  it('uno sport senza orari per il giorno lo dice a parole', async () => {
    const calcioPast = {
      courts: AVAILABILITY.courts.map((court) => ({
        ...court,
        days: court.days.map((day) => ({
          ...day,
          slots: day.slots.map((s) => (court.courtId === CALCIO_ID && day.date === TODAY ? { ...s, status: 'past' } : s)),
        })),
      })),
    };
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'GET /api/public/availability?days=15': { body: calcioPast },
      'GET /api/public/info': { body: INFO },
    });
    renderApp('/');
    const calcio = await screen.findByRole('region', { name: 'Calcio' });
    expect(calcio).toHaveTextContent('Nessun orario per questo giorno.');
    expect(within(calcio).queryByRole('listitem')).not.toBeInTheDocument();
    expect(within(sportSection('Tennis')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('chiede conferma con campo, giorno, ora, prezzo e regola delle 2 ore, poi prenota con l\'istante in ISO', async () => {
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 201, body: BOOKED },
      ...PUBLIC,
    });
    const { user, router } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    // Alle 09:00 Tennis 2 è prenotato: l'app propone l'unico campo libero, Tennis 1.
    await user.click(await screen.findByRole('button', { name: 'Tennis, 09:00: 1 campo libero' }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    expect(router.state.location.search).toContain(`court=${TENNIS_ID}`);
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(dialog).getByText(/martedì 20 ottobre/)).toBeInTheDocument();
    expect(within(dialog).getByText('09:00–10:00')).toBeInTheDocument();
    expect(within(dialog).getByText(/12,00/)).toBeInTheDocument();
    expect(within(dialog).getByText('Cancellazione gratuita fino a 2 ore prima')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    expect(await screen.findByRole('heading', { name: 'Prenotazione confermata' })).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    expect(post?.body).toEqual({ courtId: TENNIS_ID, startsAt: '2026-10-20T07:00:00.000Z' });
    expect(post?.headers.get('x-csrf-token')).toBe('csrf-1');
    expect(screen.getByRole('link', { name: 'Vedi le mie prenotazioni' })).toHaveAttribute('href', '/area');
  });

  it('con la tessera non attiva spiega cosa fare, senza codici tecnici', async () => {
    mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 403, body: { error: { code: 'CARD_NOT_ACTIVE' } } },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: 'Calcio, 10:30: Libero' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('La tua tessera non è ancora attiva. Passa in reception con un documento.');
    expect(dialog).not.toHaveTextContent('CARD_NOT_ACTIVE');
    expect(within(dialog).getByRole('button', { name: 'Sì, prenota' })).toBeEnabled();
  });

  it('se la fascia viene presa da altri mostra il motivo e non permette di riprovare', async () => {
    let taken = false;
    mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': () => {
        taken = true;
        return { status: 409, body: { error: { code: 'SLOT_TAKEN' } } };
      },
      'GET /api/public/availability?days=15': () => ({
        body: {
          courts: AVAILABILITY.courts.map((court) => ({
            ...court,
            days: court.days.map((day) => ({
              ...day,
              slots: day.slots.map((s) => (taken && s.startsAt === rome(TOMORROW, '09:00') && court.courtId === CALCIO_ID ? { ...s, status: 'booked' } : s)),
            })),
          })),
        },
      }),
      'GET /api/public/info': { body: INFO },
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: 'Calcio, 09:00: Libero' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    expect(await within(dialog).findByText(/appena stato prenotato da qualcun altro/)).toBeInTheDocument();
    await waitFor(() => { expect(within(dialog).getByRole('button', { name: 'Sì, prenota' })).toBeDisabled(); });
  });

  it('se il campo proposto viene preso, prenota da solo l\'altro campo allo stesso prezzo', async () => {
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': ({ body }) =>
        (body as { courtId: string }).courtId === TENNIS_ID
          ? { status: 409, body: { error: { code: 'SLOT_TAKEN' } } }
          : { status: 201, body: { ...BOOKED, courtId: TENNIS2_ID, startsAt: rome(TOMORROW, '10:00'), endsAt: rome(TOMORROW, '11:00') } },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    await user.click(await screen.findByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    const done = await screen.findByRole('dialog', { name: 'Prenotazione confermata' });
    expect(done).toHaveTextContent('Tennis 1 è stato appena prenotato da qualcun altro: ti abbiamo dato Tennis 2.');
    expect(done).toHaveTextContent(/Ti aspettiamo: Tennis 2, /);
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    expect(posts.map((c) => (c.body as { courtId: string }).courtId)).toEqual([TENNIS_ID, TENNIS2_ID]);
  });

  it('se l\'altro campo costa diverso chiede di nuovo conferma', async () => {
    const pricier = (court: { courtId: string; priceCents: number }) => (court.courtId === TENNIS2_ID ? { ...court, priceCents: 1500 } : court);
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': ({ body }) =>
        (body as { courtId: string }).courtId === TENNIS_ID
          ? { status: 409, body: { error: { code: 'SLOT_TAKEN' } } }
          : { status: 201, body: { ...BOOKED, courtId: TENNIS2_ID, priceCents: 1500 } },
      'GET /api/public/availability?days=15': { body: { courts: AVAILABILITY.courts.map(pricier) } },
      'GET /api/public/info': { body: { ...INFO, courts: INFO.courts.map(pricier) } },
    });
    const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    await user.click(await screen.findByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    expect(await within(dialog).findByText('Tennis 1 è stato appena prenotato da qualcun altro. È libero Tennis 2 a 15,00 €: vuoi prenotarlo?')).toBeInTheDocument();
    expect(within(dialog).getByText('Tennis 2')).toBeInTheDocument();
    expect(within(dialog).getByText('15,00 €')).toBeInTheDocument();
    expect(within(dialog).queryByText('Tennis 1')).not.toBeInTheDocument();
    // Il prezzo è cambiato: nessuna richiesta senza un nuovo «Sì, prenota».
    expect(posts()).toHaveLength(1);
    const confirm = within(dialog).getByRole('button', { name: 'Sì, prenota' });
    await waitFor(() => { expect(confirm).toBeEnabled(); });
    expect(posts()).toHaveLength(1);

    await user.click(confirm);
    const done = await screen.findByRole('dialog', { name: 'Prenotazione confermata' });
    expect(done).toHaveTextContent(/Ti aspettiamo: Tennis 2, /);
    // Il cambio l'ha confermato il cliente: niente «ti abbiamo dato».
    expect(done).not.toHaveTextContent(/ti abbiamo dato/);
    expect(posts().map((c) => (c.body as { courtId: string }).courtId)).toEqual([TENNIS_ID, TENNIS2_ID]);
  });

  it('se anche l\'altro campo viene preso non riprova più e mostra il motivo', async () => {
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 409, body: { error: { code: 'SLOT_TAKEN' } } },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    await user.click(await screen.findByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    expect(await within(dialog).findByText(/appena stato prenotato da qualcun altro\. Scegline un altro/)).toBeInTheDocument();
    await waitFor(() => { expect(within(dialog).getByRole('button', { name: 'Sì, prenota' })).toBeDisabled(); });
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    // Un tentativo per campo, uno dopo l'altro: mai in giro all'infinito.
    expect(posts.map((c) => (c.body as { courtId: string }).courtId)).toEqual([TENNIS_ID, TENNIS2_ID]);
  });

  it('se il campo proposto è già preso all\'apertura, propone l\'altro campo libero con il suo prezzo', async () => {
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 201, body: { ...BOOKED, courtId: TENNIS2_ID, startsAt: AT_10, priceCents: 1500 } },
      'GET /api/public/availability?days=15': { body: availabilityWith({ [TENNIS_ID]: { bookedAt10: true }, [TENNIS2_ID]: { priceCents: 1500 } }) },
      'GET /api/public/info': { body: INFO },
    });
    // Come al ritorno dall'accesso: l'indirizzo propone Tennis 1, che nel frattempo è stato preso.
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis&court=${TENNIS_ID}&start=${encodeURIComponent(AT_10)}`);
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    expect(within(dialog).getByText('Tennis 2')).toBeInTheDocument();
    expect(within(dialog).getByText('15,00 €')).toBeInTheDocument();
    expect(within(dialog).queryByText('Tennis 1')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));
    const done = await screen.findByRole('dialog', { name: 'Prenotazione confermata' });
    expect(done).toHaveTextContent(/Ti aspettiamo: Tennis 2, /);
    expect(done).not.toHaveTextContent(/ti abbiamo dato/);
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    expect(posts.map((c) => c.body)).toEqual([{ courtId: TENNIS2_ID, startsAt: AT_10 }]);
  });

  it('se il campo mostrato viene preso mentre il dialogo è aperto, propone l\'altro e lo dice prima di prenotare', async () => {
    let refreshed = false;
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 201, body: { ...BOOKED, courtId: TENNIS2_ID, startsAt: AT_10, priceCents: 1500 } },
      'GET /api/public/availability?days=15': () => ({
        body: refreshed ? availabilityWith({ [TENNIS_ID]: { bookedAt10: true }, [TENNIS2_ID]: { priceCents: 1500 } }) : AVAILABILITY,
      }),
      'GET /api/public/info': { body: INFO },
    });
    const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    await user.click(await screen.findByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(dialog).getByText('12,00 €')).toBeInTheDocument();

    refreshed = true;
    backToTab();

    // Campo e prezzo cambiano sotto gli occhi del cliente: il dialogo lo dice, non li scambia in silenzio.
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Tennis 1 non è più libero. È libero Tennis 2 a 15,00 €: vuoi prenotarlo?');
    expect(within(dialog).getByText('Tennis 2')).toBeInTheDocument();
    expect(within(dialog).getByText('15,00 €')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    const confirm = within(dialog).getByRole('button', { name: 'Sì, prenota' });
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    const done = await screen.findByRole('dialog', { name: 'Prenotazione confermata' });
    expect(done).toHaveTextContent(/Ti aspettiamo: Tennis 2, /);
    expect(done).not.toHaveTextContent(/ti abbiamo dato/);
    expect(posts().map((c) => (c.body as { courtId: string }).courtId)).toEqual([TENNIS2_ID]);
  });

  it('se il prezzo del campo mostrato cambia mentre il dialogo è aperto, lo dice prima di prenotare', async () => {
    let refreshed = false;
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 201, body: { ...BOOKED, startsAt: AT_10, priceCents: 1400 } },
      'GET /api/public/availability?days=15': () => ({ body: refreshed ? availabilityWith({ [TENNIS_ID]: { priceCents: 1400 } }) : AVAILABILITY }),
      'GET /api/public/info': { body: INFO },
    });
    const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    await user.click(await screen.findByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    expect(within(dialog).getByText('12,00 €')).toBeInTheDocument();

    refreshed = true;
    backToTab();

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Il prezzo di Tennis 1 è cambiato: ora costa 14,00 €. Vuoi prenotarlo?');
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(dialog).getByText('14,00 €')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));
    expect(await screen.findByRole('dialog', { name: 'Prenotazione confermata' })).toHaveTextContent(/Ti aspettiamo: Tennis 1, /);
    expect(posts().map((c) => c.body)).toEqual([{ courtId: TENNIS_ID, startsAt: AT_10 }]);
  });

  it('se dopo «non è più libero» si libera un altro campo, l\'avviso vecchio lascia il posto alla nuova proposta', async () => {
    let refreshed = false;
    mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 409, body: { error: { code: 'SLOT_TAKEN' } } },
      'GET /api/public/availability?days=15': () => ({
        body: refreshed
          ? availabilityWith({ [TENNIS_ID]: { slots: { [AT_9]: 'booked' } }, [TENNIS2_ID]: { priceCents: 1500, slots: { [AT_9]: 'free' } } })
          : AVAILABILITY,
      }),
      'GET /api/public/info': { body: INFO },
    });
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    // Alle 09:00 Tennis 2 è prenotato: l'unico campo libero è Tennis 1.
    await user.click(await screen.findByRole('button', { name: 'Tennis, 09:00: 1 campo libero' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));
    expect(await within(dialog).findByText(/appena stato prenotato da qualcun altro\. Scegline un altro/)).toBeInTheDocument();
    await waitFor(() => { expect(within(dialog).getByRole('button', { name: 'Sì, prenota' })).toBeDisabled(); });

    // Poi Tennis 2 si libera, a un altro prezzo.
    refreshed = true;
    backToTab();

    expect(await within(dialog).findByText('Tennis 1 è stato appena prenotato da qualcun altro. È libero Tennis 2 a 15,00 €: vuoi prenotarlo?')).toBeInTheDocument();
    expect(within(dialog).queryByText(/Scegline un altro/)).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole('alert')).toHaveLength(1);
    expect(within(dialog).getByText('15,00 €')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sì, prenota' })).toBeEnabled();
  });

  it('chiuso il dialogo mentre la richiesta è in corso, non riprova da solo un altro campo', async () => {
    let answer: (reply: { status: number; body: unknown }) => void = () => undefined;
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
      ...PUBLIC,
    });
    const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    const availabilityGets = () => calls.filter((c) => c.method === 'GET' && c.path === '/api/public/availability?days=15').length;
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    await user.click(await screen.findByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));
    expect(posts()).toHaveLength(1);

    // Il cliente chiude mentre aspetta; poi il server dice che Tennis 1 è stato preso (Tennis 2 costa uguale).
    await user.click(within(dialog).getByRole('button', { name: 'Indietro' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const before = availabilityGets();
    answer({ status: 409, body: { error: { code: 'SLOT_TAKEN' } } });

    // La bacheca si ricarica dopo l'esito: a quel punto la risposta è stata gestita del tutto.
    await waitFor(() => { expect(availabilityGets()).toBeGreaterThan(before); });
    expect(posts()).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('il riepilogo mostra il prezzo aggiornato e il nuovo tentativo lo confronta con quello', async () => {
    let refreshed = false;
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': ({ body }) =>
        (body as { courtId: string }).courtId === TENNIS_ID
          ? { status: 409, body: { error: { code: 'SLOT_TAKEN' } } }
          : { status: 201, body: { ...BOOKED, courtId: TENNIS2_ID, startsAt: AT_10, priceCents: 1400 } },
      'GET /api/public/availability?days=15': () => ({
        body: refreshed ? availabilityWith({ [TENNIS_ID]: { priceCents: 1400 }, [TENNIS2_ID]: { priceCents: 1400 } }) : AVAILABILITY,
      }),
      'GET /api/public/info': { body: INFO },
    });
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    await user.click(await screen.findByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    expect(within(dialog).getByText('12,00 €')).toBeInTheDocument();

    refreshed = true;
    backToTab();

    expect(await within(dialog).findByText('14,00 €')).toBeInTheDocument();
    expect(within(dialog).queryByText('12,00 €')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Il prezzo di Tennis 1 è cambiato: ora costa 14,00 €. Vuoi prenotarlo?');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    // Il cliente ha visto 14,00 € e anche Tennis 2 costa 14,00 €: il nuovo tentativo parte da solo.
    const done = await screen.findByRole('dialog', { name: 'Prenotazione confermata' });
    expect(done).toHaveTextContent('Tennis 1 è stato appena prenotato da qualcun altro: ti abbiamo dato Tennis 2.');
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    expect(posts.map((c) => (c.body as { courtId: string }).courtId)).toEqual([TENNIS_ID, TENNIS2_ID]);
  });

  it('se dopo l\'apertura l\'altro campo cambia prezzo, non lo prenota da solo', async () => {
    let refreshed = false;
    const calls = mockApi({
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': ({ body }) =>
        (body as { courtId: string }).courtId === TENNIS_ID
          ? { status: 409, body: { error: { code: 'SLOT_TAKEN' } } }
          : { status: 201, body: { ...BOOKED, courtId: TENNIS2_ID, startsAt: AT_10, priceCents: 1500 } },
      'GET /api/public/availability?days=15': () => ({ body: refreshed ? availabilityWith({ [TENNIS2_ID]: { priceCents: 1500 } }) : AVAILABILITY }),
      'GET /api/public/info': { body: INFO },
    });
    const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    const { user } = renderApp(`/?day=${TOMORROW}&sport=tennis`);
    await user.click(await screen.findByRole('button', { name: 'Tennis, 10:00: 2 campi liberi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });

    refreshed = true;
    backToTab();
    // La bacheca ha i dati nuovi quando il tennis costa «da 12,00 €».
    await waitFor(() => { expect(document.body).toHaveTextContent(/da 12,00/); });
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(dialog).getByText('12,00 €')).toBeInTheDocument();
    // Stesso campo allo stesso prezzo: l'aggiornamento non disturba.
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    // Il cliente ha visto 12,00 €, Tennis 2 ora costa 15,00 €: si chiede di nuovo, senza altre richieste.
    expect(await within(dialog).findByText('Tennis 1 è stato appena prenotato da qualcun altro. È libero Tennis 2 a 15,00 €: vuoi prenotarlo?')).toBeInTheDocument();
    expect(within(dialog).getByText('15,00 €')).toBeInTheDocument();
    await waitFor(() => { expect(within(dialog).getByRole('button', { name: 'Sì, prenota' })).toBeEnabled(); });
    expect(posts()).toHaveLength(1);
  });

  it('mostra stati, giorni e prezzi nella lingua scelta, sempre in orario di Roma', async () => {
    await i18n.changeLanguage('en');
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const football = await screen.findByRole('region', { name: 'Football' });
    expect(within(football).getByRole('button', { name: 'Football, 10:30: Free' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Choose the sport' })).toBeInTheDocument();
    const tennis = sportSection('Tennis');
    expect(within(tennis).getByRole('button', { name: 'Tennis, 12:00: 2 courts free' })).toBeInTheDocument();
    expect(within(rowAt(tennis, '10:00')).getByText('Booked')).toBeInTheDocument();
    expect(within(rowAt(tennis, '11:00')).getByText('Closed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Today/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Prices and information' })).toHaveTextContent(/12\.00/);
  });

  it('al personale non offre la prenotazione: gli orari liberi non sono pulsanti', async () => {
    mockApi({ 'GET /api/auth/me': meAs('reception'), ...PUBLIC });
    renderApp('/');
    const tennis = await screen.findByRole('region', { name: 'Tennis' });
    const calcio = sportSection('Calcio');
    expect(within(tennis).getByText('2 campi liberi')).toBeInTheDocument();
    expect(within(calcio).getByText('Libero')).toBeInTheDocument();
    expect(within(tennis).queryAllByRole('button')).toHaveLength(0);
    expect(within(calcio).queryAllByRole('button')).toHaveLength(0);
    // Le righe libere sono piatte, senza ombra: non sembrano da toccare.
    const free = rowAt(tennis, '12:00').firstElementChild;
    expect(free).not.toHaveClass('shadow-card');
    expect(free).toHaveClass('ring-line/10');
  });
});
