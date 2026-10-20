import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import i18n from '../i18n';
import { setCsrfToken } from '../lib/api';
import { rome, TODAY } from './fixtures';

beforeEach(async () => {
  // Orologio fisso coerente con TODAY: si finge solo Date, così i timer reali (attese di Testing Library e user-event) continuano a scorrere.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(rome(TODAY, '12:00')) });
  await i18n.changeLanguage('it');
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  setCsrfToken(null);
  localStorage.clear();
});
