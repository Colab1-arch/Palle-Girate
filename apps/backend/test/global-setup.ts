import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { setAppRolePassword } from '../src/db/app-role.js';
import { createDb } from '../src/db/connection.js';
import { migrateToLatest } from '../src/db/migrate.js';
import { seedInitialData } from '../src/db/seed.js';

export interface PgTestConfig {
  host: string;
  port: number;
  ownerUser: string;
  ownerPassword: string;
  appPassword: string;
  templateDb: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    pg: PgTestConfig;
  }
}

let container: StartedPostgreSqlContainer | undefined;

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const config = { ownerUser: 'palle_owner', ownerPassword: 'owner-test-pw', appPassword: 'app-test-password-123', templateDb: 'palle_template' };
  container = await new PostgreSqlContainer('postgres:18-alpine')
    .withDatabase(config.templateDb)
    .withUsername(config.ownerUser)
    .withPassword(config.ownerPassword)
    .withCommand(['postgres', '-c', 'max_connections=500', '-c', 'fsync=off', '-c', 'synchronous_commit=off'])
    .start();

  const db = createDb(container.getConnectionUri(), { maxConnections: 1 });
  await migrateToLatest(db);
  await setAppRolePassword(db, config.appPassword);
  await seedInitialData(db);
  await db.destroy();

  project.provide('pg', { ...config, host: container.getHost(), port: container.getPort() });
  return async () => {
    await container?.stop();
  };
}
