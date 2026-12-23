// Applies db/migrations/*.sql in order, once each. Safe to run repeatedly.
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import postgres from "postgres";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env.local, or add it in your host's settings.");
  process.exit(1);
}

const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
const dir = new URL("../db/migrations/", import.meta.url);

try {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(727274)`;
    await tx`create schema if not exists wishlist`;
    await tx`create table if not exists wishlist.migrations (name text primary key, applied_at timestamptz not null default now())`;
    await tx`alter table wishlist.migrations enable row level security`;
    const done = new Set((await tx`select name from wishlist.migrations`).map((r) => r.name));
    for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      await tx.unsafe(await readFile(new URL(name, dir), "utf8"));
      await tx`insert into wishlist.migrations (name) values (${name})`;
      console.log("applied", name);
    }
  });
  console.log("database is up to date");
} finally {
  await sql.end();
}
