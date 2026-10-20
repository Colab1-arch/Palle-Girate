import type { Page } from '@playwright/test';

/** Accesso dalla pagina /accedi; il reindirizzamento all'area del ruolo lo fa l'applicazione. */
export async function logIn(page: Page, login: string, password: string): Promise<void> {
  await page.goto('/accedi');
  await page.getByLabel('Email o nome utente').fill(login);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
}

/** Importo come lo mostra l'interfaccia in italiano (es. «10,00 €»). */
export function euro(cents: number): string {
  return new Intl.NumberFormat('it', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}
