// Usage: npm run migrate
// Applies db/schema.sql idempotently (every statement is IF NOT EXISTS) and syncs system_tiers
// with lib/config.ts. Safe to run repeatedly, including on every deploy.
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_TIERS } from "../lib/config";
import { getPool, resetPool } from "../lib/storage/pool";
import { describeError } from "./describeError";
import { EXPECTED_COLUMNS, describeMissing, missingColumns } from "./schemaCheck";

async function applySchema(): Promise<void> {
  const sql = readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
  const pool = getPool();
  await pool.query(sql); // pg runs multi-statement strings; every statement is IF NOT EXISTS
  console.log("Schema applied (db/schema.sql is idempotent — safe to run repeatedly).");
}

// Fails when an old table with the same name (from an earlier project version) kept its old columns.
async function verifySchema(): Promise<void> {
  const { rows } = await getPool().query(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = ANY($1)`,
    [Object.keys(EXPECTED_COLUMNS)]
  );
  const actual: Record<string, string[]> = {};
  for (const r of rows) (actual[String(r.table_name)] ??= []).push(String(r.column_name));
  const missing = missingColumns(actual);
  if (Object.keys(missing).length > 0) throw new Error(describeMissing(missing));
  console.log("Schema check passed: all expected columns exist.");
}

// The reservations table references system_tiers, so the tier rows must exist. Tiers are managed by the
// admin in the dashboard: this only INSERTS the defaults that are missing (and fills the new columns of rows
// created by older versions); it never overwrites a price, a capacity or a name the admin has set.
async function syncTiers(): Promise<void> {
  const pool = getPool();

  // One-time merge: the old "standard" and "pro" PC tiers became the single "pc" tier. Reservations keep
  // the unit price they were booked at, only their tier id changes.
  const legacy = await pool.query(`SELECT id FROM system_tiers WHERE id IN ('standard', 'pro')`);
  if (legacy.rowCount) {
    const pc = DEFAULT_TIERS.find((t) => t.id === "pc")!;
    await pool.query(
      `INSERT INTO system_tiers (id, name, name_en, kind, unit_fa, unit_plural_fa, description, price_per_seat_hour, capacity, specs, theme_preset, is_active, sort_order)
       VALUES ($1, $2, $3, 'pc', $4, $5, $6, $7, $8, $9::jsonb, $10, TRUE, $11) ON CONFLICT (id) DO NOTHING`,
      [pc.id, pc.nameFa, pc.nameEn, pc.unitFa, pc.unitPluralFa, pc.description, pc.pricePerSeatHour, pc.seats, JSON.stringify(pc.specs), pc.themePreset, pc.sortOrder]
    );
    const moved = await pool.query(`UPDATE reservations SET tier = 'pc' WHERE tier IN ('standard', 'pro')`);
    await pool.query(`DELETE FROM system_tiers WHERE id IN ('standard', 'pro')`);
    console.log(`Merged the Standard and Pro tiers into "pc" (${moved.rowCount ?? 0} reservations moved).`);
  }

  for (const t of DEFAULT_TIERS) {
    await pool.query(
      `INSERT INTO system_tiers (id, name, name_en, kind, unit_fa, unit_plural_fa, description, price_per_seat_hour, capacity, specs, theme_preset, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, TRUE, $12)
       ON CONFLICT (id) DO UPDATE SET
         name_en = EXCLUDED.name_en, kind = EXCLUDED.kind, unit_fa = EXCLUDED.unit_fa, unit_plural_fa = EXCLUDED.unit_plural_fa,
         description = EXCLUDED.description, specs = EXCLUDED.specs, theme_preset = EXCLUDED.theme_preset, sort_order = EXCLUDED.sort_order
       WHERE system_tiers.name_en = '' AND system_tiers.specs = '[]'::jsonb`,
      [t.id, t.nameFa, t.nameEn, t.kind, t.unitFa, t.unitPluralFa, t.description, t.pricePerSeatHour, t.seats, JSON.stringify(t.specs), t.themePreset, t.sortOrder]
    );
  }
  console.log("system_tiers ready (defaults inserted where missing; your edits are kept).");
}

try {
  await applySchema();
  await verifySchema();
  await syncTiers();
  console.log("Done.");
} catch (e) {
  console.error(`Migration failed: ${describeError(e)}`);
  process.exitCode = 1;
} finally {
  resetPool();
}
