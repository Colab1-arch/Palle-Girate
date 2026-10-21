import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { createTestRouter } from '../router';

interface Reply {
  status?: number;
  body?: unknown;
}

/** Una risposta, oppure una funzione che la calcola; può restituire una promessa per far aspettare la risposta. */
type Handler = Reply | ((request: { body: unknown }) => Reply | Promise<Reply>);

export interface RecordedCall {
  method: string;
  path: string;
  body: unknown;
  headers: Headers;
}

function toResponse({ status = 200, body }: Reply): Response {
  const payload = status === 204 || body === undefined ? null : JSON.stringify(body);
  return new Response(payload, { status });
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
      const reply = handler === undefined ? { status: 404, body: { error: { code: 'NOT_FOUND' } } } : typeof handler === 'function' ? handler({ body }) : handler;
      return reply instanceof Promise ? reply.then(toResponse) : Promise.resolve(toResponse(reply));
    }),
  );
  return calls;
}

export const ME_ANONYMOUS: Reply = { status: 401, body: { error: { code: 'UNAUTHENTICATED' } } };

export function meAs(role: 'customer' | 'reception' | 'admin', mustChangePassword = false): Reply {
  return { body: { user: { id: 'u1', role, mustChangePassword, locale: 'it' }, csrfToken: 'csrf-1' } };
}

export function renderApp(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createTestRouter([path]);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { user, router };
}
