import { FEATURES } from '@palle/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { AVAILABILITY, CALCIO_ID, INFO, rome, TENNIS_ID, TOMORROW } from '../test/fixtures';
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
  state: 'active',
  paymentState: 'due',
  priceCents: 1200,
  priceNote: null,
};

describe('bacheca', () => {
  it('mostra le fasce con testo e colore: libero, prenotato, chiuso, passato', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const table = await screen.findByRole('table');

    const tennis = within(table).getByRole('columnheader', { name: /Tennis 1/ });
    expect(tennis).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: /Calcio 1/ })).toBeInTheDocument();

    const row = (time: string) => within(table).getByRole('rowheader', { name: time }).closest('tr');
    const rowAt = (time: string) => {
      const found = row(time);
      if (!found) throw new Error(`riga ${time} non trovata`);
      return within(found);
    };
    expect(rowAt('09:00').getAllByText('Passato')).toHaveLength(2);
    expect(rowAt('10:00').getByText('Prenotato')).toBeInTheDocument();
    expect(rowAt('11:00').getByText('Chiuso')).toBeInTheDocument();
    expect(rowAt('12:00').getByText('Libero')).toBeInTheDocument();

    // Solo le fasce libere si possono toccare.
    expect(within(table).getAllByRole('button')).toHaveLength(2);
    expect(within(table).getByRole('button', { name: /Libero.*Tennis 1.*12:00/ })).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: /Libero.*Calcio 1, 10:30/ })).toBeInTheDocument();
  });

  it('cambia giorno con i pulsanti e mostra prezzi e orari della struttura', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    const { user } = renderApp('/');
    await screen.findByRole('table');
    expect(screen.getByRole('button', { name: /Oggi/ })).toHaveAttribute('aria-pressed', 'true');
    // Nessun testo sotto i 18 px: l'etichetta «Oggi» ha la stessa dimensione del resto.
    expect(screen.getByText('Oggi')).not.toHaveClass('text-sm');

    await user.click(screen.getByRole('button', { name: /20 ott/ }));
    const table = screen.getByRole('table');
    expect(within(table).queryByText('Passato')).not.toBeInTheDocument();
    expect(within(table).getAllByRole('button')).toHaveLength(4);

    const info = screen.getByRole('region', { name: 'Prezzi e informazioni' });
    expect(info).toHaveTextContent(/Tennis 1/);
    expect(info).toHaveTextContent(/12,00/);
    expect(info).toHaveTextContent(/60,00/);
    expect(info).toHaveTextContent(/09:00/);
    expect(info).toHaveTextContent(/22:00/);
  });

  it('da anonimo, toccando una fascia libera porta all\'accesso e poi torna al giorno e alla fascia scelti', async () => {
    const calls = mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/login': meAs('customer'),
      ...PUBLIC,
    });
    const { user, router } = renderApp('/');
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: /20 ott/ }));
    await user.click(screen.getByRole('button', { name: /Libero.*Tennis 1, 10:00/ }));

    expect(await screen.findByRole('heading', { name: 'Accedi', level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accedi');

    await user.type(screen.getByLabelText('Email'), 'mario@example.com');
    await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toContain(`day=${TOMORROW}`);
    expect(within(dialog).getByText('Tennis 1')).toBeInTheDocument();
    expect(within(dialog).getByText('10:00–11:00')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/bookings')).toBe(false);
  });

  it('chiede conferma con campo, giorno, ora, prezzo e regola delle 2 ore, poi prenota con l\'istante in ISO', async () => {
    const calls = mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 201, body: BOOKED },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: /Libero.*Tennis 1.*09:00/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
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
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 403, body: { error: { code: 'CARD_NOT_ACTIVE' } } },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: /Libero.*Calcio 1, 10:30/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('La tua tessera non è ancora attiva. Passa in reception.');
    expect(dialog).not.toHaveTextContent('CARD_NOT_ACTIVE');
    expect(within(dialog).getByRole('button', { name: 'Sì, prenota' })).toBeEnabled();
  });

  it('con CARD_EXPIRES_BEFORE_SLOT mostra la data di scadenza', async () => {
    mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer'),
      'POST /api/me/bookings': { status: 422, body: { error: { code: 'CARD_EXPIRES_BEFORE_SLOT', details: { validUntil: '2027-12-13' } } } },
      ...PUBLIC,
    });
    const { user } = renderApp(`/?day=${TOMORROW}`);
    await user.click(await screen.findByRole('button', { name: /Libero.*Calcio 1, 10:30/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'La tua tessera scade il 13/12/2027: non puoi prenotare una partita dopo quella data.',
    );
  });

  it('se la fascia viene presa da altri mostra il motivo e non permette di riprovare', async () => {
    let taken = false;
    mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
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
    await user.click(await screen.findByRole('button', { name: /Libero.*Calcio 1.*09:00/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, prenota' }));

    expect(await within(dialog).findByText(/appena stato prenotato da qualcun altro/)).toBeInTheDocument();
    await waitFor(() => { expect(within(dialog).getByRole('button', { name: 'Sì, prenota' })).toBeDisabled(); });
  });

  it('mostra stati, giorni e prezzi nella lingua scelta, sempre in orario di Roma', async () => {
    await i18n.changeLanguage('de');
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': ME_ANONYMOUS, ...PUBLIC });
    renderApp('/');
    const table = await screen.findByRole('table');
    expect(within(table).getAllByText('Vorbei').length).toBeGreaterThan(0);
    expect(within(table).getByText('Gebucht')).toBeInTheDocument();
    expect(within(table).getByText('Geschlossen')).toBeInTheDocument();
    expect(within(table).getAllByText('Frei').length).toBeGreaterThan(0);
    expect(within(table).getByRole('rowheader', { name: '12:00' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Heute/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Preise und Informationen' })).toHaveTextContent(/12,00/);
  });

  it('al personale non offre la prenotazione: le fasce libere non sono pulsanti', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': meAs('reception'), ...PUBLIC });
    renderApp('/');
    const table = await screen.findByRole('table');
    expect(within(table).getAllByText('Libero').length).toBeGreaterThan(0);
    expect(within(table).queryAllByRole('button')).toHaveLength(0);
  });
});
