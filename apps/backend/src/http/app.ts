import { BlockList, isIP } from 'node:net';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { DomainError } from '../domain/errors.js';
import { HTTP_STATUS, sendError } from './errors.js';
import { registerSecurityHooks } from './hooks.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { disputeRoutes } from './routes/disputes.js';
import { healthRoutes } from './routes/health.js';
import { meRoutes } from './routes/me.js';
import { publicRoutes } from './routes/public.js';
import { staffBookingRoutes } from './routes/staff-bookings.js';
import { staffCustomerRoutes } from './routes/staff-customers.js';
import type { AppDeps, AuthState, RouteInfo } from './types.js';

const CLIENT_ERROR_CODES: Readonly<Record<number, string>> = {
  400: 'INVALID_INPUT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'TOO_MANY_REQUESTS',
};

/** Header di sicurezza essenziali per le risposte che escono prima degli hook (helmet non ha girato). */
const FALLBACK_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  'cache-control': 'no-store',
};

/** Loopback, link-local e privati/unique-local (come proxy-addr: loopback, linklocal, uniquelocal), anche in forma IPv4-mapped. */
const PRIVATE_ADDRESSES = new BlockList();
for (const [net, prefix] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]] as const) {
  PRIVATE_ADDRESSES.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [['fe80::', 10], ['fc00::', 7]] as const) PRIVATE_ADDRESSES.addSubnet(net, prefix, 'ipv6');
PRIVATE_ADDRESSES.addAddress('::1', 'ipv6');

function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  return family !== 0 && PRIVATE_ADDRESSES.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const app = Fastify({
    logger: config.logLevel === 'silent'
      ? false
      : {
          level: config.logLevel,
          ...(config.logStream ? { stream: config.logStream } : {}),
          // Come quello predefinito di Fastify, ma senza la query string: ricerche come ?q=cognome sono dati personali.
          serializers: {
            req: (request: FastifyRequest) => ({
              method: request.method,
              url: request.url.split('?')[0],
              hostname: request.hostname,
              remoteAddress: request.ip,
            }),
          },
          // I serializzatori predefiniti di Fastify non registrano gli header: la redazione protegge
          // dai segreti scritti nei log per errore in chiamate personalizzate (a qualunque chiave di primo livello).
          redact: {
            paths: [
              'headers.cookie', 'headers["x-csrf-token"]', 'headers.authorization', 'headers["set-cookie"]',
              '*.headers.cookie', '*.headers["x-csrf-token"]', '*.headers.authorization', '*.headers["set-cookie"]',
              'password', '*.password', 'newPassword', '*.newPassword', 'currentPassword', '*.currentPassword',
              'phone', '*.phone',
            ],
            censor: '[redatto]',
          },
        },
    // Fastify 5 con un numero come trustProxy non si fida di nessuno (fail-closed): serve una funzione che conta gli hop.
    // Un hop è fidato solo se rientra nel numero di proxy E ha un indirizzo privato: un client che raggiunge il backend
    // direttamente da un indirizzo pubblico non può scegliersi l'IP con X-Forwarded-For.
    trustProxy: config.trustProxy > 0 ? (address: string, hop: number) => hop < config.trustProxy && isPrivateAddress(address) : false,
    bodyLimit: 32 * 1024,
    // URL malformati (es. "%E0%A4%A") non arrivano agli hook né al gestore degli errori: rispondiamo qui, in JSON.
    frameworkErrors: (_error, _request, reply) => {
      for (const [name, value] of Object.entries(FALLBACK_HEADERS)) void reply.header(name, value);
      if (config.cookieSecure) void reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
      void sendError(reply, 400, 'INVALID_INPUT');
    },
  });
  app.decorate('deps', deps);
  app.decorate('routeTable', [] as RouteInfo[]);

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: { defaultSrc: ["'self'"], frameAncestors: ["'none'"], objectSrc: ["'none'"], baseUri: ["'self'"] },
    },
    hsts: config.cookieSecure ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => ({ statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'Troppe richieste' }),
  });
  registerSecurityHooks(app);
  // Le risposte dell'API non devono mai finire in una cache (dati personali, sessioni, disponibilità).
  app.addHook('onSend', (request, reply, payload, done) => {
    if (request.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.setNotFoundHandler((_request, reply) => sendError(reply, 404, 'NOT_FOUND'));
  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof DomainError) {
      // `auth` è valorizzato dall'hook onRequest: se un errore arriva prima, non c'è nessun attore.
      const auth = request.auth as AuthState | undefined;
      const hidden = error.code === 'FORBIDDEN' && auth?.actor?.role === 'customer';
      return hidden ? sendError(reply, 404, 'NOT_FOUND') : sendError(reply, HTTP_STATUS[error.code], error.code, error.details);
    }
    if (error instanceof ZodError) {
      return sendError(reply, 400, 'INVALID_INPUT', { fields: error.issues.map((i) => i.path.join('.')) });
    }
    const status = typeof error === 'object' && error !== null && 'statusCode' in error ? Number(error.statusCode) : 500;
    if (status >= 400 && status < 500) return sendError(reply, status, CLIENT_ERROR_CODES[status] ?? 'BAD_REQUEST');
    request.log.error({ err: error }, 'Errore non gestito');
    return sendError(reply, 500, 'INTERNAL');
  });

  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(publicRoutes);
  await app.register(meRoutes);
  await app.register(staffCustomerRoutes);
  await app.register(staffBookingRoutes);
  await app.register(disputeRoutes);
  await app.register(adminRoutes);
  return app;
}
