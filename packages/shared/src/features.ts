/** Funzioni in più dell'app: ognuna si accende per nome nella variabile FEATURES; vuota = tutte spente. */
export const FEATURES = [
  'registration', 'reception', 'disputes', 'closures', 'manual_strikes', 'card_replacement',
  'series', 'customer_special', 'price_hours', 'facility_info', 'extra_languages',
] as const;

export type FeatureName = (typeof FEATURES)[number];
