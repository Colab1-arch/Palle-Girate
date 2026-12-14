import { FEATURES } from '@palle/shared';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { STATUS_OK } from '../test/fixtures';
import { ME_ANONYMOUS, featuresOn, meAs, mockApi, renderApp } from '../test/render';

describe('informativa privacy', () => {
  it('/privacy si apre senza accesso e mostra il titolo dell\'informativa', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(), 'GET /api/auth/me': ME_ANONYMOUS });
    renderApp('/privacy');
    expect(await screen.findByRole('heading', { name: 'Informativa sulla privacy' })).toBeInTheDocument();
  });

  it('il fondo della bacheca ha il link «Privacy»', async () => {
    mockApi({
      'GET /api/public/features': featuresOn(),
      'GET /api/auth/me': ME_ANONYMOUS,
      'GET /api/public/availability': { body: [] },
    });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  });

  it('un cliente con privacyPending su /area vede l\'informativa e il pulsante «Ho letto», non le prenotazioni', async () => {
    mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('customer', false, true),
      'GET /api/me/status': { body: STATUS_OK },
    });
    renderApp('/area');
    expect(await screen.findByRole('heading', { name: 'Informativa sulla privacy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ho letto' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Le mie prenotazioni' })).not.toBeInTheDocument();
  });

  it('«Ho letto» chiama POST /api/me/privacy/read, ricarica l\'utente e mostra l\'area', async () => {
    let pending = true;
    const calls = mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': () => meAs('customer', false, pending),
      'GET /api/me/status': { body: STATUS_OK },
      'GET /api/me/bookings?scope=upcoming': { body: [] },
      'GET /api/me/bookings?scope=past': { body: [] },
      'POST /api/me/privacy/read': () => {
        pending = false;
        return { status: 204 };
      },
    });
    const { user } = renderApp('/area');
    await user.click(await screen.findByRole('button', { name: 'Ho letto' }));
    expect(await screen.findByRole('heading', { name: 'Le mie prenotazioni' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/privacy/read')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Ho letto' })).not.toBeInTheDocument();
  });
});
