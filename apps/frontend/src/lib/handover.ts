/**
 * «Libera e prenota per chi subentra» (M5): il campo e l'ora liberati viaggiano nell'indirizzo, da «Oggi» alla ricerca
 * del cliente e da lì alla sua scheda, dove la prenotazione si apre già su quella scelta.
 */
export interface Handover {
  courtId: string;
  startsAt: string;
}

export function readHandover(params: URLSearchParams): Handover | null {
  const courtId = params.get('campo');
  const time = new Date(params.get('dalle') ?? '').getTime();
  if (!courtId || Number.isNaN(time)) return null;
  // Lo stesso formato delle ore libere della finestra di prenotazione, per riconoscerla tra quelle.
  return { courtId, startsAt: new Date(time).toISOString() };
}

/** La parte `?…` dell'indirizzo, vuota se non c'è niente da portare. */
export function handoverSearch(handover: Handover | null): string {
  return handover ? `?${new URLSearchParams({ campo: handover.courtId, dalle: handover.startsAt }).toString()}` : '';
}
