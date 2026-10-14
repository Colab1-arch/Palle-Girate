/** Errore restituito dall'API (`{ error: { code, details? } }`) o dalla rete (status 0, codice NETWORK). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(status: number, code: string, details?: Readonly<Record<string, unknown>>) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const CSRF_METHODS: ReadonlySet<Method> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let csrfToken: string | null = null;
const unauthorizedListeners = new Set<() => void>();

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

/** Chiamato quando una risposta è 401: la sessione non c'è più (scaduta o chiusa altrove). */
export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function toApiError(status: number, body: unknown): ApiError {
  const error = isRecord(body) ? body.error : undefined;
  if (isRecord(error) && typeof error.code === 'string') {
    return new ApiError(status, error.code, isRecord(error.details) ? error.details : undefined);
  }
  return new ApiError(status, status >= 500 ? 'INTERNAL' : 'UNKNOWN');
}

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers = new Headers();
  if (CSRF_METHODS.has(method) && csrfToken) headers.set('x-csrf-token', csrfToken);
  const init: RequestInit = { method, credentials: 'same-origin', headers };
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, 'NETWORK');
  }

  const data = await readJson(response);
  if (!response.ok) {
    if (response.status === 401) {
      csrfToken = null;
      unauthorizedListeners.forEach((listener) => { listener(); });
    }
    throw toApiError(response.status, data);
  }
  if (isRecord(data) && typeof data.csrfToken === 'string') csrfToken = data.csrfToken;
  return data as T;
}

export const api = {
  get: <T = unknown>(path: string): Promise<T> => request<T>('GET', path),
  post: <T = unknown>(path: string, body?: unknown): Promise<T> => request<T>('POST', path, body),
  put: <T = unknown>(path: string, body?: unknown): Promise<T> => request<T>('PUT', path, body),
  patch: <T = unknown>(path: string, body?: unknown): Promise<T> => request<T>('PATCH', path, body),
  del: <T = unknown>(path: string, body?: unknown): Promise<T> => request<T>('DELETE', path, body),
};
