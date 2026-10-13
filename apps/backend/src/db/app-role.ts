import { sql, type Kysely } from 'kysely';

/** Abilita il login del ruolo palle_app con la password del .env (quotata lato server con %L). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- non dipende dallo schema
export async function setAppRolePassword(db: Kysely<any>, password: string): Promise<void> {
  const { rows } = await sql<{ stmt: string }>`
    SELECT format('ALTER ROLE palle_app WITH LOGIN PASSWORD %L', ${password}::text) AS stmt
  `.execute(db);
  const stmt = rows[0]?.stmt;
  if (!stmt) throw new Error('Impossibile preparare la password del ruolo palle_app');
  await sql.raw(stmt).execute(db);
}
