import { devices, type BrowserContextOptions } from '@playwright/test';

/** Telefono dei clienti. */
export const MOBILE: BrowserContextOptions = { ...devices['Pixel 7'] };

/** PC del gabbiotto, dove lavora l'admin: Chrome desktop a 1280×800. */
export const DESKTOP: BrowserContextOptions = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };
