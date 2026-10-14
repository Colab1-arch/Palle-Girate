import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { DomainError } from '../domain/errors.js';
import { HTTP_STATUS, sendError } from './errors.js';
import { registerSecurityHooks } from './hooks.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { meRoutes } from './routes/me.js';
import { publicRoutes } from './routes/public.js';
import { staffBookingRoutes } from './routes/staff-bookings.js';
import { staffCustomerRoutes } from './routes/staff-customers.js';
import type { AppDeps, RouteInfo } from './types.js';

const CLIENT_ERROR_CODES: Readonly<Record<number, string>> = {
  400: 'INVALID_INPUT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'TOO_MANY_REQUESTS',
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const app = Fastify({
    logger: config.logLevel === 'silent'
      ? false
      : {
          level: config.logLevel,
          ...(config.logStream ? { stream: config.logStream } : {}),
          // I serializzatori predefiniti di Fastify non registrano gli header: la redazione protegge
          // dai segreti scritti nei log per errore in chiamate personalizzate (a qualunque chiave di primo livello).
          redact: {
            paths: [
              'headers.cookie', 'headers["x-csrf-token"]', 'headers.authorization', 'headers["set-cookie"]',
              '*.headers.cookie', '*.headers["x-csrf-token"]', '*.headers.authorization', '*.headers["set-cookie"]',
              'password', '*.password', 'newPassword', '*.newPassword', 'currentPassword', '*.currentPassword',
            ],
            censor: '[redatto]',
          },
        },
    trustProxy: config.trustProxy,
    bodyLimit: 32 * 1024,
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

  app.setNotFoundHandler((_request, reply) => sendError(reply, 404, 'NOT_FOUND'));
  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof DomainError) {
      const hidden = error.code === 'FORBIDDEN' && request.auth.actor?.role === 'customer';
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
  await app.register(adminRoutes);
  return app;
}
