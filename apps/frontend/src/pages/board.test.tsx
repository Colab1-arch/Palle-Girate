import { FEATURES } from '@palle/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { AVAILABILITY, busy, CALCIO_ID, INFO, rome, TENNIS_ID, TOMORROW } from '../test/fixtures';
import { ME_ANONYMOUS, meAs, featuresOn, mockApi, renderApp } from '../test/render';

const PUBLIC = {
  'GET /api/public/availability?days=15': { body: AVAILABILITY },
  'GET /api/public/info': { body: INFO },
};

const BOOKED = {
  id: 'b-new',
  courtId: TENNIS_ID,
  customerId: 'u1',
  label: null,
  kind: 'standard',
  seriesId: null,
  startsAt: rome(TOMORROW, '09:00'),
  endsAt: rome(TOMORROW, '10:00'),
  originalEndsAt: null,
  state: 'active',
  paymentState: 'due',
  priceCents: 1200,
  priceNote: null,
};

const board = () => screen.findByRole('region', { name: /Fasce orarie di/ });

describe('bacheca a tabellone (M1)', () => {
  it('mostra le partite come targhette in parole: prenotato, chiuso, passato; gli spazi liberi sono pulsanti', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const table = await board();
    expect(within(table).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(table).getByText('Calcio 1')).toBeInTheDocument();
    expect(within(table).getByTitle('Prenotato 10:00–11:00')).toBeInTheDocument();
    expect(within(table).getByTitle('Chiuso 11:00–12:00')).toBeInTheDocument();
    expect(within(table).getByTitle('Passato 08:00–09:30')).toBeInTheDocument();
    // Gli spazi liberi dopo adesso (09:40): sul tennis dalle 12, sul calcio da adesso.
    expect(within(table).getByRole('button', { name: 'Tennis 1: libero dalle 12:00 alle 22:00' })).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Calcio 1: libero dalle 09:40 alle 22:00' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Campi liberi oggi' })).toBeInTheDocument();
  });

  it('cambia giorno con le caselle e mostra prezzi e orari della struttura', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    const { user } = renderApp('/');
    await board();
    expect(screen.getByRole('button', { name: 'lunedì 19 ottobre' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'martedì 20 ottobre' }));
    const table = await board();
    expect(within(table).queryByTitle(/^Passato/)).not.toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Tennis 1: libero dalle 09:00 alle 22:00' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Campi liberi martedì 20 ottobre' })).toBeInTheDocument();

    const info = screen.getByRole('region', { name: 'Prezzi e informazioni' });
    expect(info).toHaveTextContent(/Tennis 1/);
    expect(info).toHaveTextContent(/12,00/);
    expect(info).toHaveTextContent(/09:00/);
  });

  it('da anonimo la finestrella porta all\'accesso e poi torna al giorno e all\'orario scelti', async () => {
    const calls = mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/login': meAs('customer'),
      ...PUBLIC,
    });
    const { user, router } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: 'Tennis 1: libero dalle 09:00 alle 22:00' }));
    const pop = screen.getByRole('dialog', { name: 'Prenotazione da confermare' });
    expect(within(pop).getByText('09:00–10:00')).toBeInTheDocument();
    await user.click(within(pop).getByRole('button', { name: 'Accedi per prenotare' }));

    expect(await screen.findByRole('heading', { name: 'Accedi', level: 1 })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Email'), 'mario@example.com');
    await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));

    const back = await screen.findByRole('dialog', { name: 'Prenotazione da confermare' });
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toContain(`day=${TOMORROW}`);
    expect(within(back).getByText('09:00–10:00')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/bookings')).toBe(false);
  });

  it('la finestrella mostra orario, campo e prezzo; le frecce spostano di un quarto d\'ora; «Prenota» invia l\'istante in ISO', async () => {
    const calls = mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'GET /api/me/bookings?scope=upcoming': { body: [] },
      'POST /api/me/bookings': { status: 201, body: BOOKED },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: 'Tennis 1: libero dalle 09:00 alle 22:00' }));
    const pop = screen.getByRole('dialog', { name: 'Prenotazione da confermare' });
    expect(within(pop).getByText('09:00–10:00')).toBeInTheDocument();
    expect(within(pop).getByText(/Tennis 1 · 12 €/)).toBeInTheDocument();
    expect(within(pop).getByRole('button', { name: 'Inizio un quarto d\'ora prima' })).toBeDisabled();
    await user.click(within(pop).getByRole('button', { name: 'Inizio un quarto d\'ora dopo' }));
    expect(within(pop).getByText('09:15–10:15')).toBeInTheDocument();
    await user.click(within(pop).getByRole('button', { name: 'Inizio un quarto d\'ora prima' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(pop).getByRole('button', { name: 'Prenota' }));
    expect(await screen.findByRole('heading', { name: 'Prenotazione confermata' })).toBeInTheDocument();
    expect(screen.getByText('Cancellazione gratuita fino a 2 ore prima')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/bookings');
    expect(post?.body).toEqual({ courtId: TENNIS_ID, startsAt: '2026-10-20T07:00:00.000Z' });
    expect(post?.headers.get('x-csrf-token')).toBe('csrf-1');
    expect(screen.getByRole('link', { name: 'Vedi le mie prenotazioni' })).toHaveAttribute('href', '/area');
  });

  it('al telefono la finestrella è un foglio fisso in basso, sopra a tutto, e il tabellone scorre nel suo riquadro', async () => {
    mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'GET /api/me/bookings?scope=upcoming': { body: [] },
      ...PUBLIC,
    });
    const { user, router } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: 'Tennis 1: libero dalle 09:00 alle 22:00' }));
    const pop = screen.getByRole('dialog', { name: 'Prenotazione da confermare' });
    // Fisso in basso e largo quanto lo schermo; l'aggancio all'orario vale solo da PC (`lg:`), mai come stile in linea.
    expect(pop).toHaveClass('fixed', 'bottom-0', 'left-0', 'right-0', 'z-50', 'lg:absolute');
    expect(pop.style.left).toBe('');
    expect(pop.style.right).toBe('');
    expect(within(pop).getByRole('button', { name: 'Prenota' })).toHaveFocus();
    // Il tabellone è largo e scorre di lato dentro il suo riquadro, senza allargare la pagina.
    const table = await board();
    expect(within(table).getByText('Tennis 1').closest('.overflow-x-auto')).not.toBeNull();

    await user.click(within(pop).getByRole('button', { name: 'Chiudi' }));
    expect(screen.queryByRole('dialog', { name: 'Prenotazione da confermare' })).not.toBeInTheDocument();
    expect(router.state.location.search).toBe(`?day=${TOMORROW}`);
  });

  it('le partite del socio sono «La tua» sul tabellone e nella colonna «Le tue partite»', async () => {
    const mine = { ...BOOKED, id: 'b1', courtName: 'Tennis 1', startsAt: rome(TOMORROW, '18:00'), endsAt: rome(TOMORROW, '19:00'), cancellation: 'free', cancelReason: null, adminNote: null, adminMove: null };
    mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'GET /api/me/bookings?scope=upcoming': { body: [mine] },
      'GET /api/public/availability?days=15': {
        body: { ...AVAILABILITY, courts: AVAILABILITY.courts.map((c) => (c.courtId === TENNIS_ID ? { ...c, days: c.days.map((d) => (d.date === TOMORROW ? { ...d, busy: [busy(TOMORROW, '18:00', 60)] } : d)) } : c)) },
      },
      'GET /api/public/info': { body: INFO },
    });
    renderApp(`/?day=${TOMORROW}`);
    const table = await board();
    expect(await within(table).findByTitle('La tua 18:00–19:00')).toBeInTheDocument();
    const aside = screen.getByRole('complementary', { name: 'Le tue partite' });
    expect(aside).toHaveTextContent('1 prenotazioni attive su 3: puoi prenotarne ancora 2.');
    expect(aside).toHaveTextContent('18:00–19:00');
  });

  it('con la tessera non attiva la finestrella spiega cosa fare, senza codici tecnici', async () => {
    mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'GET /api/me/bookings?scope=upcoming': { body: [] },
      'POST /api/me/bookings': { status: 403, body: { error: { code: 'CARD_NOT_ACTIVE' } } },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: 'Calcio 1: libero dalle 09:00 alle 22:00' }));
    const pop = screen.getByRole('dialog', { name: 'Prenotazione da confermare' });
    await user.click(within(pop).getByRole('button', { name: 'Prenota' }));
    expect(await within(pop).findByRole('alert')).toHaveTextContent('La tua tessera non è ancora attiva. Passa al gabbiotto.');
    expect(pop).not.toHaveTextContent('CARD_NOT_ACTIVE');
  });

  it('con CARD_EXPIRES_BEFORE_SLOT mostra la data di scadenza', async () => {
    mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'GET /api/me/bookings?scope=upcoming': { body: [] },
      'POST /api/me/bookings': { status: 422, body: { error: { code: 'CARD_EXPIRES_BEFORE_SLOT', details: { validUntil: '2027-12-13' } } } },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: 'Calcio 1: libero dalle 09:00 alle 22:00' }));
    const pop = screen.getByRole('dialog', { name: 'Prenotazione da confermare' });
    await user.click(within(pop).getByRole('button', { name: 'Prenota' }));
    expect(await within(pop).findByRole('alert')).toHaveTextContent('La tua tessera scade il 13/12/2027: non puoi prenotare una partita dopo quella data.');
  });

  it('se l\'orario viene preso da altri lo dice e il tabellone si aggiorna', async () => {
    let taken = false;
    mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'GET /api/me/bookings?scope=upcoming': { body: [] },
      'POST /api/me/bookings': () => {
        taken = true;
        return { status: 409, body: { error: { code: 'SLOT_TAKEN' } } };
      },
      'GET /api/public/availability?days=15': () => ({
        body: taken
          ? { ...AVAILABILITY, courts: AVAILABILITY.courts.map((c) => (c.courtId === CALCIO_ID ? { ...c, days: c.days.map((d) => (d.date === TOMORROW ? { ...d, busy: [busy(TOMORROW, '09:00', 90)], starts: d.starts.filter((s) => s >= rome(TOMORROW, '10:30')) } : d)) } : c)) }
          : AVAILABILITY,
      }),
      'GET /api/public/info': { body: INFO },
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: 'Calcio 1: libero dalle 09:00 alle 22:00' }));
    const pop = screen.getByRole('dialog', { name: 'Prenotazione da confermare' });
    await user.click(within(pop).getByRole('button', { name: 'Prenota' }));
    expect(await screen.findByText(/appena stato prenotato da qualcun altro/)).toBeInTheDocument();
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Calcio 1: libero dalle 10:30 alle 22:00' })).toBeInTheDocument(); });
  });

  it('mostra stati, giorni e prezzi nella lingua scelta, sempre in orario di Roma', async () => {
    await i18n.changeLanguage('de');
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const table = await screen.findByRole('region', { name: /Montag, 19\. Oktober/ });
    expect(within(table).getAllByText('Vorbei').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('Gebucht').length).toBeGreaterThan(0);
    expect(within(table).getByText('Geschlossen')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Preise und Informationen' })).toHaveTextContent(/12,00/);
  });

  it('al personale non offre la prenotazione: gli spazi liberi non sono pulsanti', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': meAs('reception'), ...PUBLIC });
    renderApp('/');
    const table = await board();
    expect(within(table).getByTitle('Prenotato 10:00–11:00')).toBeInTheDocument();
    expect(within(table).queryAllByRole('button')).toHaveLength(0);
  });
});
