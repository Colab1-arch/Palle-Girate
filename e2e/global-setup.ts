import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/**
 * Prepara i dati E2E in un processo figlio con tsx e la condizione `development` (come la CLI del backend), così il codice
 * del backend non passa dal caricatore di Playwright. tsx si risolve dal workspace del backend, che lo dichiara.
 */
export default function globalSetup(): void {
  const backendRequire = createRequire(new URL('../apps/backend/package.json', import.meta.url));
  const tsxCli = backendRequire.resolve('tsx/cli');
  const script = fileURLToPath(new URL('./helpers/prepare-data.ts', import.meta.url));
  const result = spawnSync(process.execPath, [tsxCli, '--conditions=development', script], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      'Preparazione dei dati E2E fallita (vedi sopra). Serve lo stack avviato con '
      + '`docker compose -f compose.yaml -f compose.dev.yaml up -d --build` e il file .env nella radice.',
    );
  }
}
