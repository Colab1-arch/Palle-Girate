import { FEATURES } from '@palle/shared';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { ME_ANONYMOUS, featuresOn, mockApi, renderApp } from '../test/render';

function session(role: 'customer' | 'reception', locale: 'it' | 'en' | 'de' | 'fr') {
  return { body: { user: { id: 'u1', role, mustChangePassword: false, locale }, csrfToken: 'csrf-1' } };
}

describe('lingua del cliente', () => {
  it('al caricamento della sessione il cliente vede il sito nella lingua del suo profilo', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': session('customer', 'de') });
    renderApp('/area');
    expect(await screen.findByRole('heading', { name: 'Meine Buchungen', level: 1 })).toBeInTheDocument();
    expect(i18n.resolvedLanguage).toBe('de');
  });

  it('dopo l\'accesso passa alla lingua del profilo', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': ME_ANONYMOUS, 'POST /api/auth/login': session('customer', 'fr') });
    const { user } = renderApp('/accedi');
    await user.type(await screen.findByLabelText('Email'), 'mario@example.com');
    await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));
    expect(await screen.findByRole('heading', { name: 'Mes réservations', level: 1 })).toBeInTheDocument();
  });

  it('il personale resta in italiano, qualunque sia la lingua del profilo', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': session('reception', 'en') });
    renderApp('/gestionale');
    expect(await screen.findByRole('heading', { name: 'Gestionale', level: 1 })).toBeInTheDocument();
    expect(i18n.resolvedLanguage).toBe('it');
  });

  it('un cliente può poi scegliere un\'altra lingua dal selettore, che resta scelta', async () => {
    mockApi({ 'GET /api/public/features': featuresOn(...FEATURES), 'GET /api/auth/me': session('customer', 'de') });
    const { user } = renderApp('/area');
    await screen.findByRole('heading', { name: 'Meine Buchungen', level: 1 });
    await user.selectOptions(screen.getByLabelText('Sprache'), 'en');
    expect(await screen.findByRole('heading', { name: 'My bookings', level: 1 })).toBeInTheDocument();
  });
});
