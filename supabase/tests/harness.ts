/**
 * Runs our real migrations + seed on PGlite (Postgres compiled to WebAssembly, in memory),
 * with small stand-ins for the Supabase parts (auth schema, roles, realtime publication).
 * Lets `npx vitest run` check RLS and the RPC business rules without Docker or a project.
 */
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SUPABASE_DIR = fileURLToPath(new URL('..', import.meta.url));

const SUPABASE_STANDINS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;  -- the secret key
  create schema auth;
  create schema extensions;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public, extensions to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  -- like Supabase: new public tables/functions are granted to API roles by default
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create publication supabase_realtime;
`;

export async function createTestDb() {
  const db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(SUPABASE_STANDINS);
  const migrations = readdirSync(join(SUPABASE_DIR, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  for (const f of migrations) await db.exec(readFileSync(join(SUPABASE_DIR, 'migrations', f), 'utf8'));
  await db.exec(SEED_SQL);
  return db;
}

export const SEED_SQL = readFileSync(join(SUPABASE_DIR, 'seed.sql'), 'utf8');

export type Result<T = Record<string, unknown>> = { rows: T[]; err?: undefined } | { rows?: undefined; err: string };

/** Run SQL as a logged-in user (uid) or as anon (null), the way PostgREST does. */
/** Run SQL as the secret key (service_role: bypasses RLS, but still needs GRANTs). */
export async function runAsService<T = Record<string, unknown>>(
  db: PGlite, sql: string, params: unknown[] = [],
): Promise<Result<T>> {
  await db.exec('reset role');
  await db.exec('set role service_role');
  try {
    return { rows: (await db.query<T>(sql, params)).rows };
  } catch (e) {
    return { err: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}

export async function runAs<T = Record<string, unknown>>(
  db: PGlite, uid: string | null, sql: string, params: unknown[] = [],
): Promise<Result<T>> {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return { rows: (await db.query<T>(sql, params)).rows };
  } catch (e) {
    return { err: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}
