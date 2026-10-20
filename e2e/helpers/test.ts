import { test as base, expect, type Page } from '@playwright/test';

/** Testi con cui Chromium segnala una violazione della Content Security Policy (Review Focus 5). */
const CSP_MARKERS = ['Content Security Policy', 'Refused to'];

const isCspMessage = (text: string): boolean => CSP_MARKERS.some((marker) => text.includes(marker));

/** Raccoglie le violazioni CSP di tutte le pagine osservate; a fine test, se ce n'è anche una sola, il test fallisce. */
export class CspGuard {
  readonly violations: string[] = [];

  watch(page: Page): void {
    page.on('console', (message) => {
      if (isCspMessage(message.text())) this.violations.push(`console.${message.type()} su ${page.url()}: ${message.text()}`);
    });
    page.on('pageerror', (error) => {
      if (isCspMessage(error.message)) this.violations.push(`pageerror su ${page.url()}: ${error.message}`);
    });
  }
}

/** `test` di Playwright con la guardia CSP sempre attiva sulla pagina del test; le altre pagine si aggiungono con `cspGuard.watch`. */
export const test = base.extend<{ cspGuard: CspGuard }>({
  cspGuard: [
    async ({ page }, use) => {
      const guard = new CspGuard();
      guard.watch(page);
      await use(guard);
      expect(guard.violations, 'Violazioni della Content Security Policy').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
