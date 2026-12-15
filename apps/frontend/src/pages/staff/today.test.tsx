import { FEATURES } from '@palle/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AVAILABILITY, CALCIO_ID, INFO, rome, TODAY } from '../../test/fixtures';
import { featuresOn, meAs, mockApi, renderApp } from '../../test/render';
import { agendaEntry } from '../../test/staffFixtures';
import type { AgendaEntry } from '../../lib/staffTypes';
import { canRelease, releasePoint } from './ReleaseDialog';

// Adesso (ora della bacheca, AVAILABILITY.now) sono le 09:40 di oggi.
const NOW_MS = new Date(rome(TODAY, '09:40')).getTime();

/** Calcio 1, 09:00–10:30: partita in corso e non pagata (non presentato). */
const PLAYING = agendaEntry({
  bookingId: 'b-play', courtId: CALCIO_ID, courtName: 'Calcio 1', startsAt: rome(TODAY, '09:00'), endsAt: rome(TODAY, '10:30'), priceCents: 6000,
  customerName: 'Luca Bianchi',
});
/** Tennis 1, 10:00–11:00: da incassare prima di giocare. */
const NEXT = agendaEntry();

function todayApi(role: 'reception' | 'admin', agenda: unknown[], extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/public/features': featuresOn(...FEATURES),
    'GET /api/auth/me': meAs(role),
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    'GET /api/public/info': { body: INFO },
    [`GET /api/staff/agenda?date=${TODAY}`]: { body: agenda },
    'GET /api/staff/unpaid': { body: [] },
    ...extra,
  });
}

describe('gestionale: «Oggi»', () => {
  it('mostra chi è in campo, chi deve pagare prima di giocare, i non presentati e i debiti', async () => {
    todayApi('reception', [PLAYING, NEXT]);
    renderApp('/gestionale');
    expect(await screen.findByRole('heading', { name: 'Oggi', level: 1 })).toBeInTheDocument();

    const live = await screen.findByRole('region', { name: 'Adesso in campo' });
    expect(await within(live).findByText('Calcio 1')).toBeInTheDocument();
    expect(within(live).getByText('Non presentato')).toBeInTheDocument();
    expect(within(live).getByText('Libero')).toBeInTheDocument();

    const collect = screen.getByRole('region', { name: /Da incassare prima di giocare/ });
    expect(within(collect).getByRole('button', { name: 'Incassa: Mario Rossi, Tennis 1' })).toBeInTheDocument();
    const noShows = screen.getByRole('region', { name: /Non presentati oggi/ });
    expect(within(noShows).getByText('in corso', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Nessun debito aperto.')).toBeInTheDocument();
    // La reception non libera il campo.
    expect(screen.queryByRole('button', { name: 'Libera il campo' })).not.toBeInTheDocument();
  });
});

describe('gestionale: «Libera il campo» (M5)', () => {
  const entry = (overrides: Record<string, unknown>) => ({ ...PLAYING, originalEndsAt: null, ...overrides }) as unknown as AgendaEntry;

  it('il campo si libera dal quarto d\'ora successivo ad adesso', () => {
    expect(new Date(releasePoint(NOW_MS)).toISOString()).toBe(rome(TODAY, '09:45'));
    expect(new Date(releasePoint(new Date(rome(TODAY, '09:45')).getTime())).toISOString()).toBe(rome(TODAY, '10:00'));
  });

  it('solo a partita in corso, attiva, non già liberata e con almeno un quarto d\'ora libero', () => {
    expect(canRelease(entry({}), NOW_MS)).toBe(true);
    expect(canRelease(entry({ startsAt: rome(TODAY, '10:00'), endsAt: rome(TODAY, '11:00') }), NOW_MS)).toBe(false);
    expect(canRelease(entry({ endsAt: rome(TODAY, '09:45') }), NOW_MS)).toBe(false);
    expect(canRelease(entry({ state: 'cancelled' }), NOW_MS)).toBe(false);
    expect(canRelease(entry({ originalEndsAt: rome(TODAY, '10:30'), endsAt: rome(TODAY, '10:00') }), NOW_MS)).toBe(false);
  });

  it('solo l\'admin vede il pulsante, e solo sulla partita in corso', async () => {
    todayApi('admin', [PLAYING, NEXT]);
    renderApp('/gestionale');
    const noShows = await screen.findByRole('region', { name: /Non presentati oggi/ });
    expect(await within(noShows).findByRole('button', { name: 'Libera il campo' })).toBeInTheDocument();
    const collect = screen.getByRole('region', { name: /Da incassare prima di giocare/ });
    expect(within(collect).queryByRole('button', { name: 'Libera il campo' })).not.toBeInTheDocument();
  });

  it('la finestra mostra da quando il campo è libero, chiama la liberazione e riporta la fine decisa dal server', async () => {
    const calls = todayApi('admin', [PLAYING], { 'POST /api/staff/bookings/b-play/release': { body: { endsAt: rome(TODAY, '10:00') } } });
    const { user } = renderApp('/gestionale');
    const noShows = await screen.findByRole('region', { name: /Non presentati oggi/ });
    await user.click(await within(noShows).findByRole('button', { name: 'Libera il campo' }));

    const dialog = await screen.findByRole('dialog', { name: 'Libera il campo' });
    expect(dialog).toHaveTextContent('Libero dalle 09:45');
    expect(dialog).toHaveTextContent(/Deve comunque 60\s€/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Libera il campo' }));
    expect(await screen.findByText('Campo liberato dalle 10:00.')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/api/staff/bookings/b-play/release');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('«Libera e prenota per chi subentra» porta alla ricerca del cliente con il campo e l\'ora liberati', async () => {
    todayApi('admin', [PLAYING], { 'POST /api/staff/bookings/b-play/release': { body: { endsAt: rome(TODAY, '10:00') } } });
    const { user, router } = renderApp('/gestionale');
    const noShows = await screen.findByRole('region', { name: /Non presentati oggi/ });
    await user.click(await within(noShows).findByRole('button', { name: 'Libera il campo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Libera il campo' });
    await user.click(within(dialog).getByRole('button', { name: 'Libera e prenota per chi subentra' }));

    await waitFor(() => { expect(router.state.location.pathname).toBe('/gestionale/cerca'); });
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get('campo')).toBe(CALCIO_ID);
    expect(params.get('dalle')).toBe(rome(TODAY, '10:00'));
  });

  it('l\'anteprima conta anche il tempo passato da quando è arrivata l\'ora del server', async () => {
    todayApi('admin', [PLAYING]);
    const { user } = renderApp('/gestionale');
    const noShows = await screen.findByRole('region', { name: /Non presentati oggi/ });
    const button = await within(noShows).findByRole('button', { name: 'Libera il campo' });
    // Sul computer sono passati 10 minuti dall'ultima lettura della bacheca: per il server sono le 09:50.
    vi.setSystemTime(Date.now() + 10 * 60_000);
    await user.click(button);
    expect(await screen.findByRole('dialog', { name: 'Libera il campo' })).toHaveTextContent('Libero dalle 10:00');
  });
});
