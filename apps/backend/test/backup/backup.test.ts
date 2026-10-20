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

/** Database creati dal ripristino accanto a quello del test (`<tmp>_ripristino`, `<tmp>_prima_<data>`). */
function sideDatabases(): string[] {
  const out = psql('postgres', `SELECT datname FROM pg_database WHERE starts_with(datname, '${tempDb}_') ORDER BY datname;`);
  return out === '' ? [] : out.split(/\r?\n/);
}

function restore(file: string): SpawnSyncReturns<string> {
  return run(bash, ['scripts/restore.sh', file], 'RIPRISTINA\n', { RESTORE_DB: tempDb, RESTORE_SKIP_MIGRATE: '1' });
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
    let extra: string[] = [];
    try {
      extra = sideDatabases();
    } catch {
      // Se l'elenco non si legge si elimina almeno il database del test.
    }
    for (const name of [tempDb, ...extra]) {
      run('docker', ['compose', 'exec', '-T', 'db', 'dropdb', '-U', owner, '--if-exists', '--force', name]);
    }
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

  it('il ripristino con RIPRISTINA riporta la riga com’era e conserva il database precedente', () => {
    expect(dumpFile).toBeDefined();
    const result = restore(dumpFile ?? '');
    expect(result.status, result.stderr).toBe(0);
    expect(psql(tempDb, 'SELECT testo FROM note WHERE id = 1;')).toBe('originale');
    // eslint-disable-next-line security/detect-non-literal-regexp -- nome del database generato dal test
    const previous = new RegExp(`conservato come "(${tempDb}_prima_\\d{8}-\\d{6})"`).exec(result.stdout)?.[1];
    expect(previous, result.stdout).toBeDefined();
    expect(result.stdout).toContain(`dropdb -U "$POSTGRES_USER" ${previous ?? ''}`);
    // Il database precedente contiene i dati di prima del ripristino.
    expect(psql(previous ?? '', 'SELECT testo FROM note WHERE id = 1;')).toBe('modificato');
    expect(sideDatabases()).toEqual([previous]);
  });

  it('il ripristino riesce anche se dopo il backup è stata aggiunta una tabella con FK', () => {
    expect(dumpFile).toBeDefined();
    // Simula una migrazione successiva al backup: tabella nuova che punta a quella del dump.
    psql(
      tempDb,
      "CREATE TABLE allegati (id int PRIMARY KEY, nota_id int NOT NULL REFERENCES note (id)); INSERT INTO allegati VALUES (1, 1); UPDATE note SET testo = 'dopo-la-migrazione' WHERE id = 1;",
    );
    const before = sideDatabases();
    const result = restore(dumpFile ?? '');
    expect(result.status, result.stderr).toBe(0);
    expect(psql(tempDb, 'SELECT testo FROM note WHERE id = 1;')).toBe('originale');
    expect(psql(tempDb, "SELECT to_regclass('public.allegati') IS NULL;")).toBe('t');
    const added = sideDatabases().filter((name) => !before.includes(name));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatch(/_prima_\d{8}-\d{6}$/);
  });

  it('un dump corrotto fallisce con messaggio chiaro e lascia il database com’era', () => {
    expect(dumpFile).toBeDefined();
    // Dump valido senza gli ultimi 200 byte (i dati della tabella): pg_restore crea lo schema e poi si ferma.
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- dump creato dallo script
    const valido = readFileSync(dumpFile ?? '');
    corruptFile = path.join(rootDir, `backups/corrotto_${tempDb}.dump`);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- file temporaneo creato dal test
    writeFileSync(corruptFile, valido.subarray(0, valido.length - 200));
    psql(tempDb, "UPDATE note SET testo = 'prima-del-fallimento' WHERE id = 1;");
    const before = sideDatabases();
    const result = restore(corruptFile);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('il ripristino non è riuscito');
    expect(result.stderr).toContain("rimasto com'era");
    expect(psql(tempDb, 'SELECT testo FROM note WHERE id = 1;')).toBe('prima-del-fallimento');
    // Nessun database di appoggio rimasto (`<tmp>_ripristino`) e nessun nuovo `<tmp>_prima_<data>`.
    expect(sideDatabases()).toEqual(before);
  });

  it('il ripristino di un file inesistente fallisce subito', () => {
    const result = run(bash, ['scripts/restore.sh', 'backups/non-esiste.dump'], 'RIPRISTINA\n', { RESTORE_DB: tempDb });
    expect(result.status).toBe(1);
  });
});
