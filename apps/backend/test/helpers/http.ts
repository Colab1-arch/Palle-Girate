import { FEATURES, type FeatureName } from '@palle/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Kysely } from 'kysely';
import { onTestFinished } from 'vitest';
import type { Database, UserRole } from '../../src/db/database.js';
import { buildApp } from '../../src/http/app.js';
import { hashPassword } from '../../src/security/password.js';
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

/** App con orologio controllabile; `setup` può registrare route di prova prima di ready(). Senza `options.features` tutte le funzioni sono accese. */
export async function makeApp(
  db: Kysely<Database>, now: Date, setup?: (app: FastifyInstance) => void, options: { features?: readonly FeatureName[] } = {},
): Promise<TestApp> {
  let current = now;
  const app = await buildApp({
    db,
    cipher: testCipher,
    now: () => current,
    config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy: 0, logLevel: 'silent', features: new Set(options.features ?? FEATURES) },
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

/** Imposta una password reale e restituisce il login dell'utente. */
export async function setPassword(ownerDb: Kysely<Database>, userId: string, password: string): Promise<string> {
  await ownerDb.updateTable('users').set({ password_hash: await hashPassword(password) }).where('id', '=', userId).execute();
  return (await ownerDb.selectFrom('users').select('login').where('id', '=', userId).executeTakeFirstOrThrow()).login;
}

export async function loginAs(app: FastifyInstance, login: string, password: string): Promise<TestSession> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password } });
  if (res.statusCode !== 200) throw new Error(`Login fallito: ${res.statusCode} ${res.body}`);
  const body: { csrfToken: string } = res.json();
  return { cookie: cookieFrom(res), csrf: body.csrfToken };
}
