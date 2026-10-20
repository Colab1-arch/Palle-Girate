import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Test di integrazione di scripts/backup.sh e scripts/restore.sh sul DB di sviluppo (container "db"):
// lavora solo su un database temporaneo, mai su palle_girate né sul volume.
const rootDir = fileURLToPath(new URL('../../../../', import.meta.url));
const envPath = path.join(rootDir, '.env');
const tempDb = `backup_test_${randomBytes(4).toString('hex')}`;

// Su Windows "bash" potrebbe essere quello di WSL: si preferisce Git Bash se c'è.
const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bash = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';

// Stessi file Compose dello stack di sviluppo, così "up -d db" non ricrea il DB senza la porta pubblicata.
const composeEnv = {
  ...process.env,
  COMPOSE_FILE: 'compose.yaml:compose.dev.yaml',
  COMPOSE_PATH_SEPARATOR: ':',
  MSYS_NO_PATHCONV: '1',
};

function run(command: string, args: string[], input?: string, extraEnv: Record<string, string> = {}): SpawnSyncReturns<string> {
  return spawnSync(command, args, {
    cwd: rootDir,
    encoding: 'utf8',
    input,
    env: { ...composeEnv, ...extraEnv },
    timeout: 240_000,
  });
}

function readEnvValue(name: string, fallback: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- percorsi costanti calcolati dal test
  const line = readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${name}=`));
  return line === undefined ? fallback : line.slice(name.length + 1).trim() || fallback;
}

function psql(database: string, sql: string): string {
  const owner = readEnvValue('POSTGRES_OWNER_USER', 'palle_owner');
  const result = run('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', owner, '-d', database, '-tA', '-c', sql]);
  if (result.status !== 0) {
    throw new Error(`psql fallito (${sql}): ${result.stderr}`);
  }
  return result.stdout.trim();
}

let dumpFile: string | undefined;
let corruptFile: string | undefined;

describe('backup e ripristino manuali', { timeout: 300_000 }, () => {
  beforeAll(() => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- percorsi costanti calcolati dal test
    if (!existsSync(envPath)) {
      throw new Error('Manca il file .env nella radice del progetto: copia .env.example in .env e compilalo, poi rilancia il test.');
    }
    const up = run('docker', ['compose', 'up', '-d', '--wait', 'db']);
    if (up.status !== 0) {
      throw new Error(`Impossibile avviare il servizio db con Docker Compose: ${up.stderr}`);
    }
    const owner = readEnvValue('POSTGRES_OWNER_USER', 'palle_owner');
    const created = run('docker', ['compose', 'exec', '-T', 'db', 'createdb', '-U', owner, tempDb]);
    if (created.status !== 0) {
      throw new Error(`Impossibile creare il database temporaneo: ${created.stderr}`);
    }
    psql(tempDb, "CREATE TABLE note (id int PRIMARY KEY, testo text); INSERT INTO note VALUES (1, 'originale');");
  }, 240_000);

  afterAll(() => {
    // Pulizia sempre, anche se il test fallisce; il volume e palle_girate non vengono toccati.
    const owner = readEnvValue('POSTGRES_OWNER_USER', 'palle_owner');
    run('docker', ['compose', 'exec', '-T', 'db', 'dropdb', '-U', owner, '--if-exists', '--force', tempDb]);
    if (dumpFile !== undefined) {
      rmSync(dumpFile, { force: true });
    }
    if (corruptFile !== undefined) {
      rmSync(corruptFile, { force: true });
    }
  }, 120_000);

  it('il backup crea un dump non vuoto e ricorda la chiave di cifratura', () => {
    const result = run(bash, ['scripts/backup.sh'], undefined, { BACKUP_DB: tempDb });
    expect(result.status, result.stderr).toBe(0);
    const match = /Backup creato: (\S+\.dump)/.exec(result.stdout);
    expect(match).not.toBeNull();
    dumpFile = path.join(rootDir, match?.[1] ?? '');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- percorso del dump creato dallo script
    expect(existsSync(dumpFile)).toBe(true);
    expect(result.stdout).toContain('ENCRYPTION_KEYS');
  });

  it('una conferma diversa da RIPRISTINA annulla senza toccare nulla', () => {
    expect(dumpFile).toBeDefined();
    psql(tempDb, "UPDATE note SET testo = 'modificato' WHERE id = 1;");
    const result = run(bash, ['scripts/restore.sh', dumpFile ?? ''], 'ripristina\n', {
      RESTORE_DB: tempDb,
      RESTORE_SKIP_MIGRATE: '1',
    });
    expect(result.status).toBe(1);
    expect(psql(tempDb, 'SELECT testo FROM note WHERE id = 1;')).toBe('modificato');
  });

  it('il ripristino con RIPRISTINA riporta la riga com’era', () => {
    expect(dumpFile).toBeDefined();
    const result = run(bash, ['scripts/restore.sh', dumpFile ?? ''], 'RIPRISTINA\n', {
      RESTORE_DB: tempDb,
      RESTORE_SKIP_MIGRATE: '1',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(psql(tempDb, 'SELECT testo FROM note WHERE id = 1;')).toBe('originale');
  });

  it('un dump corrotto fallisce con messaggio chiaro e lascia il database com’era', () => {
    expect(dumpFile).toBeDefined();
    // Dump valido con la coda troncata: pg_restore parte e poi si ferma.
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- dump creato dallo script
    const valido = readFileSync(dumpFile ?? '');
    corruptFile = path.join(rootDir, `backups/corrotto_${tempDb}.dump`);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- file temporaneo creato dal test
    writeFileSync(corruptFile, valido.subarray(0, Math.floor(valido.length / 2)));
    psql(tempDb, "UPDATE note SET testo = 'prima-del-fallimento' WHERE id = 1;");
    const result = run(bash, ['scripts/restore.sh', corruptFile], 'RIPRISTINA\n', {
      RESTORE_DB: tempDb,
      RESTORE_SKIP_MIGRATE: '1',
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('il ripristino non è riuscito');
    expect(result.stderr).toContain("rimasto com'era");
    expect(psql(tempDb, 'SELECT testo FROM note WHERE id = 1;')).toBe('prima-del-fallimento');
  });

  it('il ripristino di un file inesistente fallisce subito', () => {
    const result = run(bash, ['scripts/restore.sh', 'backups/non-esiste.dump'], 'RIPRISTINA\n', { RESTORE_DB: tempDb });
    expect(result.status).toBe(1);
  });
});
