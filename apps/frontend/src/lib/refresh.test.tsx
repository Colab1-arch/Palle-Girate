import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../test/render';
import { useAvailability } from './queries';
import { useAgenda, useUnpaid } from './staffQueries';

/** Come in App.tsx: nessun aggiornamento al ritorno sulla scheda, salvo dove la schermata lo chiede. */
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function countOf(calls: ReturnType<typeof mockApi>, path: string) {
  return calls.filter((c) => c.path === path).length;
}

describe('aggiornamento automatico dei dati', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const cases: { name: string; path: string; use: () => unknown }[] = [
    { name: 'agenda', path: '/api/staff/agenda?date=2026-10-19', use: () => useAgenda('2026-10-19') },
    { name: 'elenco dei non pagati', path: '/api/staff/unpaid', use: () => useUnpaid() },
    { name: 'bacheca', path: '/api/public/availability?days=15', use: () => useAvailability() },
  ];

  for (const { name, path, use } of cases) {
    it(`${name}: si ricarica da sola ogni 60 secondi`, async () => {
      const calls = mockApi({ [`GET ${path}`]: { body: name === 'bacheca' ? { courts: [] } : [] } });
      renderHook(use, { wrapper: wrapper() });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(countOf(calls, path)).toBe(1);
      await vi.advanceTimersByTimeAsync(59_000);
      expect(countOf(calls, path)).toBe(2);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(countOf(calls, path)).toBe(3);
    });

    it(`${name}: si ricarica quando si torna sulla scheda`, async () => {
      const calls = mockApi({ [`GET ${path}`]: { body: name === 'bacheca' ? { courts: [] } : [] } });
      renderHook(use, { wrapper: wrapper() });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(countOf(calls, path)).toBe(1);
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(countOf(calls, path)).toBe(2);
    });
  }
});
