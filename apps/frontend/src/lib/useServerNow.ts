import { useState } from 'react';
import { useAvailability } from './queries';

/**
 * L'ora del server (dalla bacheca): decide cosa è passato e dove sta la linea di «adesso», così l'orologio del computer
 * non conta. Finché la bacheca non è arrivata vale l'ora di apertura della pagina.
 */
export function useServerNow(): number {
  const availability = useAvailability();
  const [mounted] = useState(() => Date.now());
  return availability.data ? new Date(availability.data.now).getTime() : mounted;
}

/**
 * L'ora del server nel momento in cui il componente compare: quella della bacheca più il tempo passato sul computer da
 * quando è arrivata (la bacheca si ricarica ogni minuto, quindi da sola può essere indietro fino a un minuto). Serve
 * dove conta il minuto, come l'anteprima di «Libera il campo»; il valore resta fermo finché il componente è aperto.
 */
export function useServerNowOnOpen(): number {
  const availability = useAvailability();
  const [value] = useState(() => {
    const now = Date.now();
    if (!availability.data) return now;
    return new Date(availability.data.now).getTime() + Math.max(0, now - availability.dataUpdatedAt);
  });
  return value;
}
