import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router';
import { vi } from 'vitest';
import type { FeatureName } from '@palle/shared';
import { AuthProvider } from '../auth/AuthContext';
import { FeaturesProvider } from '../features/FeaturesContext';
import { createTestRouter } from '../router';

interface Reply {
  status?: number;
  body?: unknown;
}

type Handler = Reply | ((request: { body: unknown }) => Reply);

export interface RecordedCall {
  method: string;
  path: string;
  body: unknown;
  headers: Headers;
}

/** Simula fetch: le chiavi sono «METODO /percorso». Un percorso non previsto risponde 404 NOT_FOUND. */
export function mockApi(routes: Record<string, Handler>): RecordedCall[] {
  const calls: RecordedCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ method, path, body, headers: new Headers(init?.headers) });
      const handler = routes[`${method} ${path}`];
      const reply: Reply = handler === undefined ? { status: 404, body: { error: { code: 'NOT_FOUND' } } } : typeof handler === 'function' ? handler({ body }) : handler;
      const status = reply.status ?? 200;
      const payload = status === 204 || reply.body === undefined ? null : JSON.stringify(reply.body);
      return Promise.resolve(new Response(payload, { status }));
    }),
  );
  return calls;
}

export const ME_ANONYMOUS: Reply = { status: 401, body: { error: { code: 'UNAUTHENTICATED' } } };

export function meAs(role: 'customer' | 'reception' | 'admin', mustChangePassword = false, privacyPending = false): Reply {
  return { body: { user: { id: 'u1', role, mustChangePassword, privacyPending, locale: 'it' }, csrfToken: 'csrf-1' } };
}

/** Risposta di `GET /api/public/features` con le funzioni indicate accese. */
export function featuresOn(...names: FeatureName[]): Reply {
  return { body: { enabled: names } };
}

export function renderApp(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createTestRouter([path]);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={queryClient}>
      <FeaturesProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </FeaturesProvider>
    </QueryClientProvider>,
  );
  return { user, router };
}
