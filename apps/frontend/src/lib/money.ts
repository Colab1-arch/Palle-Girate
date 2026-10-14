/** «12,50» o «12.5» in centesimi; `null` se non è un importo in euro valido (al massimo 2 decimali). */
export function parseEuroToCents(text: string): number | null {
  const [euros = '', decimals = '', ...rest] = text.trim().replace(',', '.').split('.');
  if (rest.length > 0 || !/^\d{1,6}$/.test(euros) || !/^\d{0,2}$/.test(decimals)) return null;
  return Number(euros) * 100 + Number(decimals.padEnd(2, '0'));
}
