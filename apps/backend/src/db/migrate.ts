import { readdir, readFile } from 'node:fs/promises';
import { sql, type Kysely } from 'kysely';
import { Migrator, type Migration, type MigrationProvider } from 'kysely/migration';

const MIGRATIONS_DIR = new URL('./migrations/', import.meta.url);

/** Ogni file .sql è una migrazione; l'ordine è quello alfabetico del nome (0001_, 0002_, ...). */
class SqlFileMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- cartella costante del pacchetto
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    const migrations: Record<string, Migration> = {};
    for (const file of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- file della cartella costante
      const text = await readFile(new URL(file, MIGRATIONS_DIR), 'utf8');
      migrations[file.replace(/\.sql$/, '')] = {
        async up(db) {
          await sql.raw(text).execute(db);
        },
      };
    }
    return migrations;
  }
}

type MigrationOutcome = Awaited<ReturnType<Migrator['migrateToLatest']>>;

function appliedNames({ error, results }: MigrationOutcome): string[] {
  if (error) throw error instanceof Error ? error : new Error('Migrazione fallita', { cause: error });
  return (results ?? []).map((r) => r.migrationName);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- il migratore lavora su qualsiasi schema
export async function migrateToLatest(db: Kysely<any>): Promise<string[]> {
  const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider() });
  return appliedNames(await migrator.migrateToLatest());
}

/** Applica le migrazioni fino a `migrationName` compresa (nome del file senza .sql). Serve ai test delle migrazioni. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- il migratore lavora su qualsiasi schema
export async function migrateTo(db: Kysely<any>, migrationName: string): Promise<string[]> {
  const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider() });
  return appliedNames(await migrator.migrateTo(migrationName));
}
