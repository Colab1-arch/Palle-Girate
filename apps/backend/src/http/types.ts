import type { UserActor, ServiceContext } from '../domain/context.js';
import type { SessionInfo } from '../security/sessions.js';

export type Access = 'public' | 'authenticated' | 'customer' | 'staff' | 'admin';
export const ACCESS_LEVELS: readonly Access[] = ['public', 'authenticated', 'customer', 'staff', 'admin'];

export interface AppConfig {
  appOrigin: string;
  cookieSecure: boolean;
  /** Numero di proxy fidati davanti al backend (0 = nessuno): Fastify legge l'IP da X-Forwarded-For saltando quegli hop. */
  trustProxy: number;
  logLevel: string;
  /** Solo per i test della redazione dei log. */
  logStream?: NodeJS.WritableStream;
}

export interface AppDeps extends ServiceContext {
  config: AppConfig;
}

export interface AuthState {
  session: SessionInfo | null;
  actor: UserActor | null;
}

export interface RouteInfo {
  method: string;
  url: string;
  access: Access;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
    /** Route raggiungibili anche con la password temporanea ancora da cambiare. */
    allowWhilePasswordChange?: boolean;
  }
  interface FastifyRequest {
    auth: AuthState;
  }
  interface FastifyInstance {
    deps: AppDeps;
    routeTable: RouteInfo[];
  }
}
