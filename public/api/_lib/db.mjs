import pg from "pg";
import { applyMigrations } from "./schema.mjs";

const cache = globalThis;

function databaseUrl() {
  return process.env.DATABASE_URL?.trim() ?? "";
}

export function databaseConfigured() {
  return databaseUrl() !== "";
}

export function attachLocalDatabase(query) {
  cache.assessmentLocalSql = query;
}

function unconfigured() {
  const error = new Error("DATABASE_URL is not set");
  error.code = "database_unconfigured";
  return error;
}

async function postgresSql(text, params) {
  cache.assessmentPool ??= new pg.Pool({
    connectionString: databaseUrl(),
    max: process.env.VERCEL ? 1 : 5,
    idleTimeoutMillis: 10_000,
  });
  cache.assessmentMigrated ??= migratePostgres().catch((error) => {
    cache.assessmentMigrated = undefined;
    throw error;
  });
  await cache.assessmentMigrated;
  const result = await cache.assessmentPool.query(text, params);
  return result.rows;
}

async function migratePostgres() {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL_UNPOOLED?.trim() || databaseUrl(),
  });
  await client.connect();
  try {
    await client.query("set lock_timeout = '60s'");
    await client.query("select pg_advisory_lock(7272741)");
    const query = (text, params = []) => client.query(text, params).then((result) => result.rows);
    await applyMigrations({
      query,
      transaction: async (fn) => {
        await client.query("begin");
        try {
          await fn(query);
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      },
    });
  } finally {
    await client.query("select pg_advisory_unlock(7272741)").catch(() => undefined);
    await client.end();
  }
}

export async function sql(text, params = []) {
  if (databaseConfigured()) return postgresSql(text, params);
  if (typeof cache.assessmentLocalSql === "function") return cache.assessmentLocalSql(text, params);
  throw unconfigured();
}
