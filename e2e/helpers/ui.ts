// Il codice di `page.evaluate` gira nella pagina: servono i tipi del DOM.
/// <reference lib="dom" />
import type { Page } from '@playwright/test';

/** Accesso dalla pagina /accedi; il reindirizzamento all'area del ruolo lo fa l'applicazione. */
export async function logIn(page: Page, login: string, password: string): Promise<void> {
  await page.goto('/accedi');
  await page.getByLabel('Email').fill(login);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
}

/** Importo come lo mostra l'interfaccia in italiano (es. «10,00 €»). */
export function euro(cents: number): string {
  return new Intl.NumberFormat('it', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

/**
 * Ciò che allarga la pagina oltre lo schermo (al telefono la pagina non deve scorrere di lato): la pagina stessa, lo
 * sfondo di una finestra aperta e gli elementi che sporgono. Non conta ciò che sta in un riquadro che scorre di lato
 * apposta (le caselle dei giorni, il tabellone). Vuoto se va tutto bene.
 */
export async function horizontalOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const problems: string[] = [];
    const pageWidth = document.documentElement.scrollWidth;
    if (pageWidth > width) problems.push(`la pagina è larga ${String(pageWidth)} px su ${String(width)} px`);
    for (const backdrop of document.querySelectorAll<HTMLElement>('[data-testid="modal-backdrop"]')) {
      if (backdrop.scrollWidth > backdrop.clientWidth) problems.push(`la finestra è larga ${String(backdrop.scrollWidth)} px su ${String(backdrop.clientWidth)} px`);
    }
    if (problems.length === 0) return problems;
    const scrolls = (element: Element) => ['auto', 'scroll'].includes(getComputedStyle(element).overflowX) && !element.matches('[data-testid="modal-backdrop"]');
    for (const element of document.querySelectorAll('body *')) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || (box.right <= width + 0.5 && box.left >= -0.5)) continue;
      let parent = element.parentElement;
      while (parent && !scrolls(parent)) parent = parent.parentElement;
      if (parent) continue;
      const text = element.textContent.trim().slice(0, 40);
      problems.push(`<${element.tagName.toLowerCase()} class="${element.getAttribute('class') ?? ''}"> da ${String(Math.round(box.left))} a ${String(Math.round(box.right))} px «${text}»`);
      if (problems.length > 25) break;
    }
    return problems;
  });
}
