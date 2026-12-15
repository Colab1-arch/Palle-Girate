import { defineConfig } from '@playwright/test';
import process from 'node:process';
import { DESKTOP, MOBILE } from './helpers/devices.js';

/**
 * E2E contro lo stack Docker già avviato (`docker compose -f compose.yaml -f compose.dev.yaml up -d --build`).
 * Host `localhost` e non 127.0.0.1: il cookie `__Host-` e il controllo dell'origine valgono per APP_ORIGIN=http://localhost:8080.
 */
export default defineConfig({
  testDir: './tests',
  outputDir: '../test-results',
  globalSetup: './global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: '../playwright-report', open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
    locale: 'it-IT',
    timezoneId: 'Europe/Rome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'mobile',
      use: { ...MOBILE },
    },
    {
      // Il percorso completo gira solo su mobile (con l'admin in un contesto desktop): crea un cliente nuovo dal gestionale
      // a ogni esecuzione. Le rotte del gestionale non hanno limiti di frequenza; l'accesso sì (20 al minuto per IP, in
      // routes/auth.ts) e un'esecuzione completa ne fa 4 (2 nel percorso completo, 1 per progetto in unpaid-strike).
      name: 'desktop',
      use: { ...DESKTOP },
      testIgnore: ['**/board-privacy.spec.ts', '**/full-journey.spec.ts'],
    },
  ],
});
