import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ME_ANONYMOUS, meAs, mockApi, renderApp } from '../test/render';
import { returnPathFrom } from './guards';

describe('guardie del router', () => {
  it.each(['/', '/accedi', '/registrati', '/area', '/gestionale'])(
    'porta sempre al cambio password chi deve cambiarla (partendo da %s)',
    async (path) => {
      mockApi({ 'GET /api/auth/me': meAs('customer', true) });
      const { router } = renderApp(path);
      expect(await screen.findByRole('heading', { name: 'Scegli una nuova password' })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/cambia-password');
      expect(screen.getByText(/devi scegliere una nuova password tua/)).toBeInTheDocument();
    },
  );

  it('porta al cambio password anche il personale con password temporanea', async () => {
    mockApi({ 'GET /api/auth/me': meAs('reception', true) });
    const { router } = renderApp('/gestionale');
    await screen.findByRole('heading', { name: 'Scegli una nuova password' });
    expect(router.state.location.pathname).toBe('/cambia-password');
  });

  it('manda gli anonimi all\'accesso quando aprono l\'area cliente o il gestionale', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS });
    const first = renderApp('/area');
    expect(await screen.findByRole('heading', { name: 'Accedi' })).toBeInTheDocument();
    expect(first.router.state.location.pathname).toBe('/accedi');
  });

  it('lascia la bacheca aperta agli anonimi', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Campi liberi' })).toBeInTheDocument();
  });

  it('rimanda ogni ruolo alla sua area', async () => {
    mockApi({ 'GET /api/auth/me': meAs('customer') });
    const customer = renderApp('/gestionale');
    expect(await screen.findByRole('heading', { name: 'Le mie prenotazioni' })).toBeInTheDocument();
    expect(customer.router.state.location.pathname).toBe('/area');
  });

  it('il personale non entra nell\'area cliente e un utente già dentro non vede l\'accesso', async () => {
    mockApi({ 'GET /api/auth/me': meAs('admin') });
    const staff = renderApp('/area');
    expect(await screen.findByRole('heading', { name: 'Gestionale', level: 1 })).toBeInTheDocument();
    expect(staff.router.state.location.pathname).toBe('/gestionale');
    await staff.router.navigate('/accedi');
    await waitFor(() => { expect(staff.router.state.location.pathname).toBe('/gestionale'); });
    expect(screen.queryByRole('heading', { name: 'Accedi' })).not.toBeInTheDocument();
  });

  it('mostra un messaggio semplice con «Riprova» se non riesce a sapere chi è l\'utente', async () => {
    mockApi({ 'GET /api/auth/me': { status: 500, body: { error: { code: 'INTERNAL' } } } });
    renderApp('/');
    expect(await screen.findByRole('alert')).toHaveTextContent('Non riesco a collegarmi');
    expect(screen.getByRole('button', { name: 'Riprova' })).toBeInTheDocument();
  });
});

describe('ritorno dopo l\'accesso', () => {
  it('riporta il cliente al percorso da cui era partito, con giorno e fascia', async () => {
    mockApi({ 'GET /api/auth/me': meAs('customer'), 'GET /api/public/availability?days=15': { body: { courts: [] } }, 'GET /api/public/info': { status: 404 } });
    const { router } = renderApp('/area');
    await screen.findByRole('heading', { name: 'Le mie prenotazioni', level: 1 });
    await router.navigate('/accedi', { state: { from: '/?day=2026-10-20&court=c1&start=x' } });
    await waitFor(() => { expect(router.state.location.pathname).toBe('/'); });
    expect(router.state.location.search).toBe('?day=2026-10-20&court=c1&start=x');
  });

  it('il personale va sempre alla sua pagina, anche se arriva da un percorso del cliente', async () => {
    mockApi({ 'GET /api/auth/me': meAs('reception') });
    const { router } = renderApp('/gestionale');
    await screen.findByRole('heading', { name: 'Gestionale', level: 1 });
    await router.navigate('/accedi', { state: { from: '/' } });
    await waitFor(() => { expect(router.state.location.pathname).toBe('/gestionale'); });
  });

  it.each([
    [{ from: '/area' }, '/area'],
    [{ from: '/?day=2026-10-20' }, '/?day=2026-10-20'],
    [{ from: '//evil.example' }, null],
    [{ from: '/\\evil.example' }, null],
    [{ from: 'https://evil.example' }, null],
    [{ from: '/area\\evil' }, null],
    [{ from: '/area\nSet-Cookie: x=1' }, null],
    [{ from: '/area\tdopo' }, null],
    [{ from: '/area\u0000' }, null],
    [{ from: '/area\u007f' }, null],
    [{ from: '/accedi' }, null],
    [{ from: '/registrati' }, null],
    [{ from: 42 }, null],
    [null, null],
    ['/area', null],
  ])('accetta solo percorsi interni: %j', (state, expected) => {
    expect(returnPathFrom(state)).toBe(expected);
  });
});
