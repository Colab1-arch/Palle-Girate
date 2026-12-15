import { FEATURES } from '@palle/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, INFO, rome, STATUS_OK, TENNIS_ID, TOMORROW } from '../test/fixtures';
import { featuresOn, meAs, mockApi, renderApp } from '../test/render';

function customerApi(extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/public/features': featuresOn(...FEATURES),
    'GET /api/auth/me': meAs('customer'),
    'GET /api/me/status': { body: STATUS_OK },
    'GET /api/me/bookings?scope=upcoming': { body: [] },
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    'GET /api/public/info': { body: INFO },
    ...extra,
  });
}

describe('area cliente: «Prenota»', () => {
  it('mostra i tre passi con i campi e prenota campo, giorno e orario scelti', async () => {
    const calls = customerApi({ 'POST /api/me/bookings': { status: 201, body: { id: 'b-new' } } });
    const { user } = renderApp('/prenota');
    expect(await screen.findByRole('heading', { name: 'Prenota un campo', level: 1 })).toBeInTheDocument();
    const courts = await screen.findByRole('radiogroup', { name: 'Campo' });
    expect(within(courts).getAllByRole('radio').map((r) => r.querySelector('b')?.textContent)).toEqual(['Tennis 1', 'Calcio 1']);
    expect(screen.getByText('Scegli prima il campo.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prenota' })).toBeDisabled();

    await user.click(within(courts).getByRole('radio', { name: /Tennis 1/ }));
    await user.click(within(screen.getByRole('radiogroup', { name: 'Giorno' })).getByRole('radio', { name: /martedì 20 ottobre/ }));
    await user.click(within(screen.getByRole('radiogroup', { name: "Orario d'inizio" })).getByRole('radio', { name: '10:00' }));
    await user.click(screen.getByRole('button', { name: 'Prenota' }));

    expect(await screen.findByRole('dialog', { name: 'Prenotazione confermata' })).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ courtId: TENNIS_ID, startsAt: rome(TOMORROW, '10:00') });
  });
});

describe('area cliente: «Profilo»', () => {
  it('mostra i dati del socio, la password, la privacy e la cancellazione dell\'account', async () => {
    customerApi();
    renderApp('/profilo');
    expect(await screen.findByRole('heading', { name: 'Profilo', level: 1 })).toBeInTheDocument();
    expect(await screen.findByText('Mario Rossi · tessera ABCDEF1234')).toBeInTheDocument();
    expect(await screen.findByLabelText('Nome')).toHaveValue('Mario');
    expect(screen.getByRole('heading', { name: 'Password' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cambia password' })).toHaveAttribute('href', '/cambia-password');
    expect(screen.getByRole('link', { name: /Leggi l'informativa/ })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('button', { name: /Cancella/ })).toBeInTheDocument();
  });
});
