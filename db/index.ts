import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '@/db/schema';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required to connect to the database.');

const globalForDatabase = globalThis as typeof globalThis & {
  postgresClient?: ReturnType<typeof postgres>;
};

const client = globalForDatabase.postgresClient ?? postgres(databaseUrl, {
  prepare: false,
  max: 5,
});

if (process.env.NODE_ENV !== 'production') globalForDatabase.postgresClient = client;

export const db = drizzle({ client, schema });
export * from '@/db/schema';
