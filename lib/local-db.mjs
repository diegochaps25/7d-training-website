import { PGlite } from "@electric-sql/pglite";
import { applyMigrations } from "../public/api/_lib/schema.mjs";

const cache = globalThis;

function dataDirectory() {
  if (process.env.NODE_ENV === "production") return undefined;
  return process.env.PGLITE_DIR?.trim() || ".pglite";
}

async function getDatabase() {
  if (!cache.assessmentPglite) {
    cache.assessmentPglite = open().catch((error) => {
      cache.assessmentPglite = undefined;
      throw error;
    });
  }
  return cache.assessmentPglite;
}

async function open() {
  const db = new PGlite(dataDirectory());
  const query = async (text, params = []) => (await db.query(text, params)).rows;
  try {
    await applyMigrations({
      query,
      transaction: (fn) =>
        db.transaction(async (tx) => {
          await fn(async (text, params = []) => (await tx.query(text, params)).rows);
        }),
    });
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

export async function localSql(text, params = []) {
  const db = await getDatabase();
  return (await db.query(text, params)).rows;
}

export async function closeLocalDatabase() {
  const pending = cache.assessmentPglite;
  cache.assessmentPglite = undefined;
  if (!pending) return;
  const db = await pending.catch(() => undefined);
  if (db) await db.close().catch(() => undefined);
}
