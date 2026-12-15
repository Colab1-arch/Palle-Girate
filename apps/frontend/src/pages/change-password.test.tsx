import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ME_ANONYMOUS, meAs, mockApi, renderApp } from '../test/render';

describe('cambio password', () => {
  it.each([
    ['TOO_SHORT', 'La password è troppo corta: servono almeno 10 caratteri.'],
    ['TOO_COMMON', 'Questa password è troppo semplice o troppo usata.'],
    ['CONTAINS_LOGIN', 'La password non deve contenere il tuo nome utente o la tua email.'],
    ['SAME_AS_CURRENT', 'La nuova password deve essere diversa da quella attuale.'],
  ])('spiega il motivo di WEAK_PASSWORD (%s)', async (problem, text) => {
    mockApi({
      'GET /api/auth/me': meAs('customer', true),
      'POST /api/auth/change-password': { status: 400, body: { error: { code: 'WEAK_PASSWORD', details: { problem } } } },
    });
    const { user } = renderApp('/cambia-password');
    await user.type(await screen.findByLabelText('Password attuale'), 'vecchia-password');
    await user.type(screen.getByLabelText('Nuova password'), 'nuova');
    await user.click(screen.getByRole('button', { name: 'Cambia password' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert).not.toHaveTextContent('WEAK_PASSWORD');
  });

  it('se la sessione scade durante l\'uso riporta all\'accesso', async () => {
    let expired = false;
    mockApi({
      'GET /api/auth/me': () => (expired ? ME_ANONYMOUS : meAs('customer')),
      'POST /api/auth/change-password': () => {
        expired = true;
        return { status: 401, body: { error: { code: 'UNAUTHENTICATED' } } };
      },
    });
    const { user, router } = renderApp('/cambia-password');
    await user.type(await screen.findByLabelText('Password attuale'), 'vecchia-password');
    await user.type(screen.getByLabelText('Nuova password'), 'una-password-nuova-lunga');
    await user.click(screen.getByRole('button', { name: 'Cambia password' }));
    expect(await screen.findByRole('heading', { name: 'Accedi' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accedi');
  });

  it('dopo il cambio riparte dall\'area giusta del ruolo', async () => {
    let changed = false;
    const calls = mockApi({
      'GET /api/auth/me': () => meAs('reception', !changed),
      'POST /api/auth/change-password': () => {
        changed = true;
        return { body: { csrfToken: 'csrf-new' } };
      },
    });
    const { user, router } = renderApp('/gestionale');
    await user.type(await screen.findByLabelText('Password attuale'), 'temporanea-123');
    await user.type(screen.getByLabelText('Nuova password'), 'una-password-nuova-lunga');
    await user.click(screen.getByRole('button', { name: 'Cambia password' }));
    expect(await screen.findByRole('heading', { name: 'Oggi', level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/gestionale');
    expect(calls.find((c) => c.path === '/api/auth/change-password')?.body).toEqual({
      currentPassword: 'temporanea-123',
      newPassword: 'una-password-nuova-lunga',
    });
  });
  it("dopo il cambio la pagina d'arrivo dice «Password cambiata.» e la scritta sparisce navigando altrove", async () => {
    let changed = false;
    mockApi({
      'GET /api/auth/me': () => meAs('customer', !changed),
      'POST /api/auth/change-password': () => {
        changed = true;
        return { body: { csrfToken: 'csrf-new' } };
      },
    });
    const { user, router } = renderApp('/area');
    await user.type(await screen.findByLabelText('Password attuale'), 'temporanea-123');
    await user.type(screen.getByLabelText('Nuova password'), 'una-password-nuova-lunga');
    await user.click(screen.getByRole('button', { name: 'Cambia password' }));
    expect(await screen.findByRole('heading', { name: 'Campi liberi oggi', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Password cambiata.')).toBeInTheDocument();

    await router.navigate('/area');
    expect(await screen.findByRole('heading', { name: 'Le mie prenotazioni', level: 1 })).toBeInTheDocument();
    expect(screen.queryByText('Password cambiata.')).not.toBeInTheDocument();
  });

  it("senza un cambio password appena fatto la scritta non c'è", async () => {
    mockApi({ 'GET /api/auth/me': meAs('customer') });
    renderApp('/area');
    await screen.findByRole('heading', { name: 'Le mie prenotazioni', level: 1 });
    expect(screen.queryByText('Password cambiata.')).not.toBeInTheDocument();
  });
});
