import { readdir, readFile } from "node:fs/promises";

const migrationsDir = new URL("./migrations/", import.meta.url);

export function sqlStatements(text) {
  return text
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
}

export async function loadMigrations() {
  const names = (await readdir(migrationsDir).catch(() => []))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const files = [];
  for (const name of names) {
    files.push({
      name,
      sql: await readFile(new URL(name, migrationsDir), "utf8"),
    });
  }
  if (files.length === 0) throw new Error("No assessment migrations found");
  return files;
}

async function run(query, text, params = []) {
  const parts = params.length > 0 ? [text] : sqlStatements(text);
  let rows = [];
  for (const part of parts) {
    rows = await query(part, params);
  }
  return rows;
}

export async function applyMigrations({ query, transaction }) {
  await run(
    query,
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await run(query, "select name from schema_migrations")).map((row) => row.name));
  for (const file of await loadMigrations()) {
    if (done.has(file.name)) continue;
    await transaction(async (tx) => {
      for (const statement of sqlStatements(file.sql)) {
        await tx(statement);
      }
      await tx("insert into schema_migrations (name) values ($1)", [file.name]);
    });
  }
}
