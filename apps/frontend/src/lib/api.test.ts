import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, onUnauthorized, setCsrfToken } from './api';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function stubFetch(...responses: Response[]): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn();
  for (const r of responses) fetchMock.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function callInit(fetchMock: ReturnType<typeof vi.fn>, index = 0): RequestInit {
  const call = fetchMock.mock.calls[index] as [string, RequestInit];
  return call[1];
}

function headersOf(init: RequestInit): Headers {
  return new Headers(init.headers);
}

afterEach(() => {
  setCsrfToken(null);
});

describe('client API', () => {
  it('usa le credenziali della stessa origine e non manda content-type né csrf su una GET', async () => {
    setCsrfToken('tok');
    const fetchMock = stubFetch(jsonResponse(200, { ok: true }));
    await api.get('/api/public/availability');
    const init = callInit(fetchMock);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/public/availability');
    expect(init.credentials).toBe('same-origin');
    expect(init.method).toBe('GET');
    expect(headersOf(init).has('content-type')).toBe(false);
    expect(headersOf(init).has('x-csrf-token')).toBe(false);
  });

  it('salva il csrfToken ricevuto e lo invia su POST, PUT, PATCH e DELETE', async () => {
    const fetchMock = stubFetch(
      jsonResponse(200, { user: { id: 'u' }, csrfToken: 'abc' }),
      jsonResponse(200, {}),
      jsonResponse(200, {}),
      jsonResponse(200, {}),
      jsonResponse(200, {}),
    );
    await api.get('/api/auth/me');
    await api.post('/api/x', { a: 1 });
    await api.put('/api/x', { a: 1 });
    await api.patch('/api/x', { a: 1 });
    await api.del('/api/x');
    for (const i of [1, 2, 3, 4]) expect(headersOf(callInit(fetchMock, i)).get('x-csrf-token')).toBe('abc');
    expect(callInit(fetchMock, 1).method).toBe('POST');
    expect(callInit(fetchMock, 2).method).toBe('PUT');
    expect(callInit(fetchMock, 3).method).toBe('PATCH');
    expect(callInit(fetchMock, 4).method).toBe('DELETE');
  });

  it('imposta content-type JSON solo quando c\'è un corpo', async () => {
    const fetchMock = stubFetch(jsonResponse(200, {}), jsonResponse(200, {}));
    await api.post('/api/bookings/1/cancel');
    await api.post('/api/bookings', { courtId: 'c' });
    const noBody = callInit(fetchMock, 0);
    expect(headersOf(noBody).has('content-type')).toBe(false);
    expect(noBody.body).toBeUndefined();
    const withBody = callInit(fetchMock, 1);
    expect(headersOf(withBody).get('content-type')).toBe('application/json');
    expect(withBody.body).toBe(JSON.stringify({ courtId: 'c' }));
  });

  it('trasforma { error: { code, details } } in ApiError', async () => {
    stubFetch(jsonResponse(400, { error: { code: 'WEAK_PASSWORD', details: { problem: 'TOO_SHORT' } } }));
    const error = await api.post('/api/auth/change-password', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(400);
    expect(apiError.code).toBe('WEAK_PASSWORD');
    expect(apiError.details).toEqual({ problem: 'TOO_SHORT' });
  });

  it('usa un codice di ripiego quando il corpo dell\'errore non è leggibile', async () => {
    stubFetch(new Response('<html>boom</html>', { status: 502 }), new Response('', { status: 418 }));
    const first = (await api.get('/api/x').catch((e: unknown) => e)) as ApiError;
    const second = (await api.get('/api/x').catch((e: unknown) => e)) as ApiError;
    expect(first.code).toBe('INTERNAL');
    expect(second.code).toBe('UNKNOWN');
  });

  it('segnala come NETWORK un errore di rete', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const error = (await api.get('/api/x').catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(0);
    expect(error.code).toBe('NETWORK');
  });

  it('dopo un 401 dimentica il token CSRF e avvisa chi ascolta', async () => {
    const fetchMock = stubFetch(
      jsonResponse(200, { user: { id: 'u' }, csrfToken: 'abc' }),
      jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }),
      jsonResponse(200, {}),
    );
    const listener = vi.fn();
    const unsubscribe = onUnauthorized(listener);
    await api.get('/api/auth/me');
    await expect(api.post('/api/x', { a: 1 })).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(listener).toHaveBeenCalledTimes(1);
    await api.post('/api/x', { a: 2 });
    expect(headersOf(callInit(fetchMock, 1)).get('x-csrf-token')).toBe('abc');
    expect(headersOf(callInit(fetchMock, 2)).has('x-csrf-token')).toBe(false);
    unsubscribe();
  });

  it('gestisce le risposte 204 senza corpo', async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(api.post('/api/auth/logout')).resolves.toBeUndefined();
  });
});
