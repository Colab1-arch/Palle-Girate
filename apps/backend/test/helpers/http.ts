import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Kysely } from 'kysely';
import { onTestFinished } from 'vitest';
import type { Database, UserRole } from '../../src/db/database.js';
import { buildApp } from '../../src/http/app.js';
import { createSession, csrfTokenFor, sessionCookieName } from '../../src/security/sessions.js';
import { testCipher } from './fixtures.js';

export const APP_ORIGIN = 'http://localhost:3000';
export const COOKIE_NAME = sessionCookieName(true);

export interface TestApp {
  app: FastifyInstance;
  setNow: (date: Date) => void;
}

export interface TestSession {
  cookie: string;
  csrf: string;
}

/** App con orologio controllabile; `setup` può registrare route di prova prima di ready(). */
export async function makeApp(db: Kysely<Database>, now: Date, setup?: (app: FastifyInstance) => void): Promise<TestApp> {
  let current = now;
  const app = await buildApp({
    db,
    cipher: testCipher,
    now: () => current,
    config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy: false, logLevel: 'silent' },
  });
  setup?.(app);
  await app.ready();
  onTestFinished(async () => {
    await app.close();
  });
  return { app, setNow: (d) => { current = d; } };
}

export async function sessionFor(db: Kysely<Database>, user: { id: string; role: UserRole }, now: Date): Promise<TestSession> {
  const { token } = await createSession(db, user, now);
  return { cookie: `${COOKIE_NAME}=${token}`, csrf: csrfTokenFor(token) };
}

export function authHeaders(session?: TestSession): Record<string, string> {
  return session ? { cookie: session.cookie, 'x-csrf-token': session.csrf, origin: APP_ORIGIN } : { origin: APP_ORIGIN };
}

/** Estrae "nome=valore" del cookie di sessione da una risposta. */
export function cookieFrom(res: LightMyRequestResponse): string {
  const header = res.headers['set-cookie'];
  const all = Array.isArray(header) ? header : header ? [header] : [];
  const found = all.find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!found) throw new Error('Cookie di sessione assente');
  return found.split(';')[0] ?? '';
}
