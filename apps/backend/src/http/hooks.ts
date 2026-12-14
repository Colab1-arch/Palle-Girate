import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { csrfTokenFor, resolveSession, revokeSession, safeEqual, sessionCookieName } from '../security/sessions.js';
import { sendError } from './errors.js';
import type { Access, AppConfig } from './types.js';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function setSessionCookie(reply: FastifyReply, config: AppConfig, token: string, expiresAt: Date): void {
  reply.setCookie(sessionCookieName(config.cookieSecure), token, {
    httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/', expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(sessionCookieName(config.cookieSecure), { httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/' });
}

function roleAllowed(access: Access, role: string): boolean {
  switch (access) {
    case 'public':
    case 'authenticated':
      return true;
    case 'customer':
      return role === 'customer';
    case 'staff':
      return role === 'reception' || role === 'admin';
    case 'admin':
      return role === 'admin';
  }
}

/** Origin presente ma estranea → rifiuto; senza Origin, Sec-Fetch-Site cross-site → rifiuto. */
function originRejected(request: FastifyRequest, config: AppConfig): boolean {
  const origin = request.headers.origin;
  if (origin !== undefined) return origin !== config.appOrigin;
  const site = request.headers['sec-fetch-site'];
  return site !== undefined && site !== 'same-origin' && site !== 'none';
}

export function registerSecurityHooks(app: FastifyInstance): void {
  app.decorateRequest('auth');

  // Ogni route deve dichiarare chi può usarla: senza dichiarazione l'avvio fallisce.
  app.addHook('onRoute', (route) => {
    const access = route.config?.access;
    if (access === undefined) throw new Error(`La route ${String(route.method)} ${route.url} non dichiara config.access`);
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const feature = route.config?.feature;
    for (const method of methods) app.routeTable.push({ method: String(method), url: route.url, access, ...(feature ? { feature } : {}) });
  });

  app.addHook('onRequest', async (request, reply) => {
    const { config, db } = app.deps;
    const now = app.deps.now();
    request.auth = { session: null, actor: null };
    const token = request.cookies[sessionCookieName(config.cookieSecure)];
    if (token) {
      const session = await resolveSession(db, token, now);
      if (session?.role === 'reception' && !config.features.has('reception')) {
        // Reception spenta: la sessione già aperta non vale più e la richiesta prosegue da anonima.
        await revokeSession(db, session.sessionId, now);
      } else if (session) {
        request.auth = { session, actor: { type: 'user', id: session.userId, role: session.role } };
        if (session.touched) setSessionCookie(reply, config, token, session.expiresAt);
      }
    }
    if (request.is404) return;

    // Funzione spenta: la route non esiste per nessuno, nemmeno per l'admin (prima del CSRF, per non rivelarla).
    const feature = request.routeOptions.config.feature;
    if (feature !== undefined && !config.features.has(feature)) return sendError(reply, 404, 'NOT_FOUND');

    if (UNSAFE_METHODS.has(request.method)) {
      if (originRejected(request, config)) return sendError(reply, 403, 'CSRF_FAILED');
      const session = request.auth.session;
      if (session) {
        const header = request.headers['x-csrf-token'];
        if (typeof header !== 'string' || !safeEqual(header, csrfTokenFor(session.token))) return sendError(reply, 403, 'CSRF_FAILED');
      }
    }

    const routeConfig = request.routeOptions.config;
    const access = routeConfig.access ?? 'admin';
    if (access === 'public') return;
    const session = request.auth.session;
    if (!session) return sendError(reply, 401, 'UNAUTHENTICATED');
    if (session.mustChangePassword && routeConfig.allowWhilePasswordChange !== true) return sendError(reply, 403, 'PASSWORD_CHANGE_REQUIRED');
    if (session.privacyPending && routeConfig.allowWhilePrivacyPending !== true) return sendError(reply, 403, 'PRIVACY_NOTICE_REQUIRED');
    if (!roleAllowed(access, session.role)) return sendError(reply, 403, 'FORBIDDEN');
  });
}
