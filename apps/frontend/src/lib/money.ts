/** «12,50» o «12.5» in centesimi; `null` se non è un importo in euro valido (al massimo 2 decimali). */
export function parseEuroToCents(text: string): number | null {
  const [euros = '', decimals = '', ...rest] = text.trim().replace(',', '.').split('.');
  if (rest.length > 0 || !/^\d{1,6}$/.test(euros) || !/^\d{0,2}$/.test(decimals)) return null;
  return Number(euros) * 100 + Number(decimals.padEnd(2, '0'));
}

/** Centesimi come testo modificabile: 1250 diventa «12,50». */
export function centsToEuroText(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;
}
