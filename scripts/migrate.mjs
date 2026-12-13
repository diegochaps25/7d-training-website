import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const migrationsDir = new URL("../public/api/_lib/migrations/", import.meta.url);
const url = process.env.DATABASE_URL?.trim() ?? "";
const files = (await readdir(migrationsDir).catch(() => []))
  .filter((file) => file.endsWith(".sql"))
  .sort();

if (url === "" || files.length === 0) {
  console.log("migrate: nothing to do");
  process.exit(0);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED?.trim() || url });
await client.connect();
try {
  await client.query("set lock_timeout = '60s'");
  await client.query("select pg_advisory_lock(7272741)");
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await client.query("select name from schema_migrations")).rows.map((row) => row.name));
  for (const file of files.filter((name) => !done.has(name))) {
    const statements = (await readFile(new URL(file, migrationsDir), "utf8"))
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean);
    await client.query("begin");
    try {
      for (const statement of statements) await client.query(statement);
      await client.query("insert into schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`migrate: applied ${file}`);
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
} finally {
  await client.end();
}
