import type { AgendaEntry } from '../../lib/staffTypes';

export type PlateStatus = 'paid' | 'due' | 'noShow' | 'unpaid' | 'event' | 'waived';

/**
 * Lo stato di una partita come lo vede il gabbiotto (bozza «Tabellone»): pagata, da pagare, non presentato (iniziata e
 * non pagata), non pagata (multa), evento. Ogni stato ha la sua parola sulla targhetta.
 */
export function plateStatus(entry: AgendaEntry, now: number): PlateStatus {
  if (entry.customerId === null) return 'event';
  if (entry.paymentState === 'paid' || entry.priceCents === 0) return 'paid';
  if (entry.paymentState === 'waived') return 'waived';
  if (entry.paymentState === 'unpaid_strike') return 'unpaid';
  return new Date(entry.startsAt).getTime() <= now ? 'noShow' : 'due';
}

/** Classi della targhetta per stato (DESIGN.md, «Plate»): banda oro per «da pagare», rosa con banda mattone per i problemi. */
export const PLATE_TONE: Record<PlateStatus, string> = {
  paid: 'bg-cream text-brand',
  waived: 'bg-cream text-brand',
  due: 'bg-cream text-brand shadow-[inset_4px_0_0_var(--color-gold)]',
  noShow: 'bg-busy-bg text-busy-fg shadow-[inset_4px_0_0_var(--color-busy-fg)]',
  unpaid: 'bg-busy-bg text-busy-fg shadow-[inset_4px_0_0_var(--color-busy-fg)]',
  event: 'bg-sage text-[#0c2a1c]',
};

export const TAG_TONE: Record<PlateStatus, string> = {
  paid: 'bg-free-bg text-free-fg',
  waived: 'bg-free-bg text-free-fg',
  due: 'bg-gold text-gold-ink',
  noShow: 'bg-busy-fg text-white',
  unpaid: 'bg-busy-fg text-white',
  event: 'bg-brand text-cream',
};

/** «Rossi Mario» → «Rossi M.»: sulle targhette strette serve il cognome e l'iniziale. */
export function shortName(entry: AgendaEntry): string {
  if (entry.customerName === null) return entry.label ?? '';
  const [first = '', ...rest] = entry.customerName.split(' ');
  return rest.length > 0 ? `${rest.join(' ')} ${first.charAt(0)}.` : first;
}
