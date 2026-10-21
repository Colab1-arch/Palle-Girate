import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ME_ANONYMOUS, mockApi, renderApp } from '../test/render';

async function fillForm(user: UserEvent, overrides: Partial<Record<'phone' | 'password', string>> = {}) {
  await user.type(await screen.findByLabelText('Nome'), 'Mario');
  await user.type(screen.getByLabelText('Cognome'), 'Rossi');
  await user.type(screen.getByLabelText('Data di nascita'), '1990-05-17');
  await user.type(screen.getByLabelText('Email'), 'Mario@Example.com');
  await user.type(screen.getByLabelText('Telefono'), overrides.phone ?? '333 123 4567');
  await user.type(screen.getByLabelText('Password'), overrides.password ?? 'una-password-lunga');
}

describe('registrazione', () => {
  it('mostra il numero tessera e dice di passare in reception con un documento', async () => {
    const calls = mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/register': { status: 201, body: { customerId: 'c1', cardNumber: 'PG-000123' } },
    });
    const { user } = renderApp('/registrati');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Registrati' }));

    expect(await screen.findByRole('heading', { name: 'Registrazione completata' })).toBeInTheDocument();
    expect(screen.getByText('PG-000123')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Passa in reception con un documento per attivare la tessera');
    expect(calls.find((c) => c.path === '/api/auth/register')?.body).toEqual({
      firstName: 'Mario',
      lastName: 'Rossi',
      birthDate: '1990-05-17',
      email: 'mario@example.com',
      phone: '3331234567',
      password: 'una-password-lunga',
      locale: 'it',
    });
  });

  it('segnala il campo sbagliato senza chiamare il server', async () => {
    const calls = mockApi({ 'GET /api/auth/me': ME_ANONYMOUS });
    const { user } = renderApp('/registrati');
    await fillForm(user, { phone: 'abc' });
    await user.click(screen.getByRole('button', { name: 'Registrati' }));
    expect(await screen.findByText('Controlla questo campo.')).toBeInTheDocument();
    expect(screen.getByLabelText('Telefono')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.path === '/api/auth/register')).toBe(false);
  });

  it('spiega in parole semplici che l\'email è già usata', async () => {
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/register': { status: 409, body: { error: { code: 'EMAIL_TAKEN' } } },
    });
    const { user } = renderApp('/registrati');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Registrati' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Esiste già un account con questa email');
  });

  it("dalla registrazione si torna all'accesso", async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS });
    const { user, router } = renderApp('/registrati');
    const card = (await screen.findByRole('heading', { level: 1 })).closest('.shadow-card') as HTMLElement;
    await user.click(within(card).getByRole('link', { name: 'Accedi' }));
    expect(await screen.findByLabelText('Email o nome utente')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accedi');
  });
});
