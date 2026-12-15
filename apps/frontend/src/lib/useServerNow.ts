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
