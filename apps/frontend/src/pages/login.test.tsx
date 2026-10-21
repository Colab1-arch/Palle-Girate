import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { ME_ANONYMOUS, mockApi, renderApp } from '../test/render';

function loginReply(role: 'customer' | 'reception' | 'admin', mustChangePassword = false) {
  return { body: { user: { id: 'u1', role, mustChangePassword, locale: 'it' }, csrfToken: 'csrf-login' } };
}

describe('accesso', () => {
  it.each([
    ['customer', '/area', 'Le mie prenotazioni'],
    ['reception', '/gestionale', 'Gestionale'],
    ['admin', '/gestionale', 'Gestionale'],
  ] as const)('porta il ruolo %s su %s', async (role, path, heading) => {
    const calls = mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, 'POST /api/auth/login': loginReply(role) });
    const { user, router } = renderApp('/accedi');
    await user.type(await screen.findByLabelText('Email o nome utente'), 'mario@example.com');
    await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));

    expect(await screen.findByRole('heading', { name: heading, level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
    const login = calls.find((c) => c.path === '/api/auth/login');
    expect(login?.body).toEqual({ login: 'mario@example.com', password: 'una-password-lunga' });
    expect(login?.headers.get('content-type')).toBe('application/json');
  });

  it.each([
    ['it', 'Password dimenticata? Chiedila in reception: ti daremo una password temporanea.'],
    ['en', 'Forgot your password? Ask at reception: we will give you a temporary password.'],
    ['de', 'Passwort vergessen? Fragen Sie an der Rezeption nach: Sie erhalten ein vorläufiges Passwort.'],
    ['fr', 'Mot de passe oublié ? Demandez-en un à la réception : nous vous donnerons un mot de passe temporaire.'],
  ] as const)('spiega come recuperare la password (%s)', async (lng, text) => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS });
    await i18n.changeLanguage(lng);
    renderApp('/accedi');
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('con password temporanea porta al cambio password', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS, 'POST /api/auth/login': loginReply('reception', true) });
    const { user, router } = renderApp('/accedi');
    await user.type(await screen.findByLabelText('Email o nome utente'), 'reception1');
    await user.type(screen.getByLabelText('Password'), 'temporanea');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));
    expect(await screen.findByRole('heading', { name: 'Scegli una nuova password' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/cambia-password');
  });

  it('dopo l\'accesso invia il token CSRF sulle richieste che modificano dati', async () => {
    const calls = mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/login': loginReply('customer'),
      'POST /api/auth/logout': { status: 204 },
    });
    const { user } = renderApp('/accedi');
    await user.type(await screen.findByLabelText('Email o nome utente'), 'mario@example.com');
    await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));
    await screen.findByRole('heading', { name: 'Le mie prenotazioni', level: 1 });
    await user.click(screen.getByRole('button', { name: 'Esci' }));
    expect(await screen.findByRole('heading', { name: 'Campi liberi' })).toBeInTheDocument();
    const logout = calls.find((c) => c.path === '/api/auth/logout');
    expect(logout?.headers.get('x-csrf-token')).toBe('csrf-login');
    expect(logout?.headers.has('content-type')).toBe(false);
  });

  it('dopo l\'uscita la richiesta successiva non porta più il token CSRF', async () => {
    const calls = mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/login': loginReply('customer'),
      'POST /api/auth/logout': { status: 204 },
    });
    const { user } = renderApp('/accedi');
    const submitLogin = async () => {
      await user.type(await screen.findByLabelText('Email o nome utente'), 'mario@example.com');
      await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
      await user.click(screen.getByRole('button', { name: 'Accedi' }));
    };
    await submitLogin();
    await screen.findByRole('heading', { name: 'Le mie prenotazioni', level: 1 });
    await user.click(screen.getByRole('button', { name: 'Esci' }));
    await screen.findByRole('heading', { name: 'Campi liberi' });
    await user.click(screen.getByRole('link', { name: 'Accedi' }));
    await submitLogin();
    await screen.findByRole('heading', { name: 'Le mie prenotazioni', level: 1 });
    const logins = calls.filter((c) => c.path === '/api/auth/login');
    expect(logins).toHaveLength(2);
    expect(logins[1]?.headers.has('x-csrf-token')).toBe(false);
  });

  it('con i campi vuoti chiede di compilarli, senza parlare di credenziali sbagliate', async () => {
    const calls = mockApi({ 'GET /api/auth/me': ME_ANONYMOUS });
    const { user } = renderApp('/accedi');
    await user.click(await screen.findByRole('button', { name: 'Accedi' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Inserisci email o nome utente e la password.');
    expect(calls.some((c) => c.path === '/api/auth/login')).toBe(false);
  });

  it('mostra il motivo in parole semplici e non il codice tecnico', async () => {
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/login': { status: 401, body: { error: { code: 'INVALID_CREDENTIALS' } } },
    });
    const { user } = renderApp('/accedi');
    await user.type(await screen.findByLabelText('Email o nome utente'), 'mario@example.com');
    await user.type(screen.getByLabelText('Password'), 'sbagliata');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Email, nome utente o password non corretti.');
    expect(alert).not.toHaveTextContent('INVALID_CREDENTIALS');
  });

  it('con troppi tentativi spiega di aspettare', async () => {
    mockApi({
      'GET /api/auth/me': ME_ANONYMOUS,
      'POST /api/auth/login': { status: 429, body: { error: { code: 'TOO_MANY_ATTEMPTS' } } },
    });
    const { user } = renderApp('/accedi');
    await user.type(await screen.findByLabelText('Email o nome utente'), 'mario@example.com');
    await user.type(screen.getByLabelText('Password'), 'sbagliata');
    await user.click(screen.getByRole('button', { name: 'Accedi' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Troppi tentativi. Aspetta qualche minuto e riprova.');
  });

  it('la pagina di accesso offre di creare un account nella stessa pagina', async () => {
    mockApi({ 'GET /api/auth/me': ME_ANONYMOUS });
    const { user } = renderApp('/accedi');
    const link = await screen.findByRole('link', { name: 'Crea un account' });
    expect(link).toHaveAttribute('href', '/registrati');
    await user.click(link);
    expect(await screen.findByLabelText('Nome')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrati' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 }).closest('.shadow-card')).not.toBeNull();
  });
});
