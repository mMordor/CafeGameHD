// Shared PostgreSQL connection pool (singleton per process, survives dev hot-reload via globalThis).
import { Pool } from "pg";
import { StorageError } from "./types";

const g = globalThis as unknown as { __gzPool?: Pool };

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url || url.trim() === "") {
    throw new StorageError(
      "database_not_configured",
      "DATABASE_URL is not set. This build stores everything in PostgreSQL (see db/schema.sql)."
    );
  }
  return url.trim();
}

export function getPool(): Pool {
  if (g.__gzPool) return g.__gzPool;
  const url = databaseUrl();
  // Managed providers (Neon/Supabase) require TLS. node-postgres ignores sslmode, so handle it here.
  const needsSsl = /sslmode=(?:require|verify-ca|verify-full)/.test(url);
  const pool = new Pool({
    connectionString: url,
    max: 5,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
  pool.on("error", (err) => console.error(`[pg pool] ${err.message}`));
  g.__gzPool = pool;
  return pool;
}

// Test helper: drops the cached pool so a new one connects to the next URL.
export function resetPool() {
  const pool = g.__gzPool;
  if (pool) void pool.end().catch(() => {});
  g.__gzPool = undefined;
}
