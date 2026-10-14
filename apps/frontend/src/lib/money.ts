/** «1.234» o «12.345.678»: da una a tre cifre, poi gruppi di esattamente tre separati da un punto. */
function hasThousandsGroups(whole: string): boolean {
  const [head = '', ...groups] = whole.split('.');
  return groups.length > 0 && /^\d{1,3}$/.test(head) && groups.every((group) => /^\d{3}$/.test(group));
}

/**
 * «12,50», «12.5», «,50» o «1.234,50» in centesimi; `null` se non è un importo in euro valido (al massimo 2 decimali).
 * Con la virgola, i punti prima di essa sono separatori delle migliaia e devono stare a gruppi di tre cifre.
 * Senza virgola un solo punto è il separatore decimale, quindi «1.234» (tre decimali) è rifiutato invece di indovinare.
 */
export function parseEuroToCents(text: string): number | null {
  const sides = text.trim().split(',');
  if (sides.length > 2) return null;
  let normalized = sides.join('.');
  if (sides.length === 2) {
    const [whole = '', fraction = ''] = sides;
    normalized = `${hasThousandsGroups(whole) ? whole.replaceAll('.', '') : whole}.${fraction}`;
  }
  const [euros = '', decimals = '', ...rest] = normalized.split('.');
  if (rest.length > 0 || (euros === '' && decimals === '') || !/^\d{0,6}$/.test(euros) || !/^\d{0,2}$/.test(decimals)) return null;
  return Number(euros) * 100 + Number(decimals.padEnd(2, '0'));
}

/** Centesimi come testo modificabile: 1250 diventa «12,50». */
export function centsToEuroText(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;
}
