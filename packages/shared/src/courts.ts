export const SPORTS = ['calcio', 'tennis', 'canestro', 'bocce'] as const;
export type Sport = (typeof SPORTS)[number];

/** Durate fisse delle fasce (non modificabili dalla configurazione, spec §2.1). */
export const SLOT_MINUTES: Readonly<Record<Sport, 60 | 90>> = {
  calcio: 90,
  tennis: 60,
  canestro: 60,
  bocce: 60,
};
