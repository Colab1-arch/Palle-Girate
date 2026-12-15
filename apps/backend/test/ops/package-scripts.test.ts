import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const percorso = new URL('../../package.json', import.meta.url);
// Percorso fisso, nessun input esterno.
// eslint-disable-next-line security/detect-non-literal-fs-filename
const pacchetto = JSON.parse(readFileSync(percorso, 'utf8')) as { scripts: Record<string, string> };

describe('script del backend', () => {
  // Nell'immagine Docker il pacchetto condiviso ha solo `src/`: senza la condizione `development`
  // gli export puntano a `dist/`, che non esiste (ERR_MODULE_NOT_FOUND).
  it('ogni script tsx su un file di src usa --conditions=development', () => {
    const script = Object.entries(pacchetto.scripts).filter(([, cmd]) => /\btsx\b.*\bsrc\//.test(cmd));
    expect(script.length).toBeGreaterThan(0);
    for (const [nome, cmd] of script) {
      expect(cmd, `lo script ${nome}`).toContain('--conditions=development');
    }
  });
});
