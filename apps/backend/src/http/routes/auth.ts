import { changePasswordRequestSchema, loginRequestSchema, registerRequestSchema } from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { writeAudit } from '../../domain/audit.js';
import { DomainError } from '../../domain/errors.js';
import { authenticate, changePassword } from '../../modules/accounts/service.js';
import { registerCustomerOnline } from '../../modules/customers/service.js';
import { assertPasswordPolicy, hashPassword } from '../../security/password.js';
import { createSession, csrfTokenFor, revokeSession } from '../../security/sessions.js';
import { clearSessionCookie, setSessionCookie } from '../hooks.js';
import { LoginThrottle } from '../login-throttle.js';
import { parse, requireActor, requireSession } from '../validation.js';

export function authRoutes(app: FastifyInstance): void {
  const throttle = new LoginThrottle();
  const { db, config } = app.deps;

  app.post('/api/auth/register', { config: { access: 'public', feature: 'registration', rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (request, reply) => {
    const { password, ...profile } = parse(registerRequestSchema, request.body);
    assertPasswordPolicy(password, profile.email);
    const result = await registerCustomerOnline(app.deps, { ...profile, passwordHash: await hashPassword(password) });
    return reply.code(201).send({ customerId: result.customerId, cardNumber: result.cardNumber });
  });

  app.post('/api/auth/login', { config: { access: 'public', rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const body = parse(loginRequestSchema, request.body);
    const now = app.deps.now();
    const login = body.login.trim().toLowerCase();
    // Il tentativo si conta prima di verificare la password: una raffica in parallelo non supera il limite.
    if (!throttle.reserve(login, request.ip, now)) throw new DomainError('TOO_MANY_ATTEMPTS');
    const user = await authenticate(db, body.login, body.password);
    // Reception spenta: stessa risposta di una password sbagliata, e il contatore dei tentativi non si azzera.
    if (!user || (user.role === 'reception' && !config.features.has('reception'))) throw new DomainError('INVALID_CREDENTIALS');
    throttle.clear(login, request.ip);
    // Rotazione: un login dallo stesso browser invalida la sessione precedente.
    if (request.auth.session) await revokeSession(db, request.auth.session.sessionId, now);
    const { token, expiresAt } = await createSession(db, user, now, request.headers['user-agent']);
    setSessionCookie(reply, config, token, expiresAt);
    await writeAudit(db, { type: 'user', id: user.id, role: user.role }, now, { action: 'auth.login', entityType: 'user', entityId: user.id });
    return { user, csrfToken: csrfTokenFor(token) };
  });

  // Pubblica di proposito: con una sessione scaduta o revocata il logout deve comunque cancellare il cookie, non rispondere 401.
  app.post('/api/auth/logout', { config: { access: 'public' } }, async (request, reply) => {
    const { session } = request.auth;
    if (session) await revokeSession(db, session.sessionId, app.deps.now());
    clearSessionCookie(reply, config);
    return reply.code(204).send();
  });

  app.get('/api/auth/me', { config: { access: 'authenticated', allowWhilePasswordChange: true, allowWhilePrivacyPending: true } }, (request) => {
    const session = requireSession(request);
    return {
      user: { id: session.userId, role: session.role, mustChangePassword: session.mustChangePassword, privacyPending: session.privacyPending, locale: session.locale },
      csrfToken: csrfTokenFor(session.token),
    };
  });

  app.post(
    '/api/auth/change-password',
    { config: { access: 'authenticated', allowWhilePasswordChange: true, allowWhilePrivacyPending: true, rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const actor = requireActor(request);
      await changePassword(app.deps, actor, parse(changePasswordRequestSchema, request.body));
      // changePassword ha revocato tutte le sessioni: ne apriamo una nuova per questo browser.
      const { token, expiresAt } = await createSession(db, actor, app.deps.now(), request.headers['user-agent']);
      setSessionCookie(reply, config, token, expiresAt);
      return { csrfToken: csrfTokenFor(token) };
    },
  );
}
