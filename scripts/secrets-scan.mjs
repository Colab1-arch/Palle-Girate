// Scansiona l'intera storia git con gitleaks (in Docker, nessuna installazione locale).
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { resolve } from 'node:path';
import process from 'node:process';

const repo = resolve(import.meta.dirname, '..');
const image = 'zricethezav/gitleaks:v8.30.1';
const command = [
  'git config --global --add safe.directory /repo',
  'gitleaks git /repo --no-banner --redact --config /repo/.gitleaks.toml',
].join(' && ');

const result = spawnSync('docker', ['run', '--rm', '-v', `${repo}:/repo:ro`, '--entrypoint', 'sh', image, '-c', command], {
  stdio: 'inherit',
});
if (result.error) {
  console.error('Impossibile avviare Docker: è in esecuzione?', result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
