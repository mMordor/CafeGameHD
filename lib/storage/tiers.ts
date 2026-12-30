// PostgreSQL implementation of TierStore (table system_tiers).
import type { Pool } from "pg";
import { UNITS } from "../config";
import type { SpecRow, ThemePresetId, TierKind } from "../config";
import type { TierInput, TierRow } from "../tiers";
import { getPool } from "./pool";
import type { TierStore } from "./types";

const COLS =
  "id, name, name_en, kind, unit_fa, unit_plural_fa, description, price_per_seat_hour, capacity, specs, theme_preset, is_active, sort_order";

function mapRow(r: Record<string, unknown>): TierRow {
  return {
    id: String(r.id),
    kind: String(r.kind) as TierKind,
    nameFa: String(r.name),
    nameEn: String(r.name_en),
    unitFa: String(r.unit_fa),
    unitPluralFa: String(r.unit_plural_fa),
    description: String(r.description),
    pricePerSeatHour: Number(r.price_per_seat_hour), // BIGINT arrives as a string
    seats: Number(r.capacity),
    specs: (Array.isArray(r.specs) ? r.specs : []) as SpecRow[],
    themePreset: String(r.theme_preset) as ThemePresetId,
    active: Boolean(r.is_active),
    sortOrder: Number(r.sort_order),
  };
}

// camelCase input field -> column
const COLUMN: Record<string, string> = {
  nameFa: "name", nameEn: "name_en", kind: "kind", description: "description", pricePerSeatHour: "price_per_seat_hour",
  seats: "capacity", specs: "specs", themePreset: "theme_preset", active: "is_active",
};

export function createPostgresTierStore(pool: Pool = getPool()): TierStore {
  const store: TierStore = {
    async list() {
      const { rows } = await pool.query(`SELECT ${COLS} FROM system_tiers ORDER BY sort_order, id`);
      return rows.map(mapRow);
    },

    async get(id) {
      const { rows } = await pool.query(`SELECT ${COLS} FROM system_tiers WHERE id = $1`, [id]);
      return rows[0] ? mapRow(rows[0]) : null;
    },

    async inUseIds() {
      const { rows } = await pool.query(`SELECT DISTINCT tier FROM reservations`);
      return new Set(rows.map((r) => String(r.tier)));
    },

    async create(id, input: TierInput) {
      const units = UNITS[input.kind];
      await pool.query(
        `INSERT INTO system_tiers (id, name, name_en, kind, unit_fa, unit_plural_fa, description, price_per_seat_hour, capacity, specs, theme_preset, is_active, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM system_tiers))`,
        [id, input.nameFa, input.nameEn, input.kind, units.unitFa, units.unitPluralFa, input.description, input.pricePerSeatHour, input.seats, JSON.stringify(input.specs), input.themePreset, input.active]
      );
      return (await store.get(id)) as TierRow;
    },

    async update(id, patch) {
      const sets: string[] = [];
      const values: unknown[] = [];
      for (const [key, value] of Object.entries(patch)) {
        const column = COLUMN[key];
        if (!column) continue;
        values.push(key === "specs" ? JSON.stringify(value) : value);
        sets.push(`${column} = $${values.length}${key === "specs" ? "::jsonb" : ""}`);
      }
      if (patch.kind) {
        // The wording of the unit ("سیستم" / "کنسول") follows the kind.
        values.push(UNITS[patch.kind].unitFa, UNITS[patch.kind].unitPluralFa);
        sets.push(`unit_fa = $${values.length - 1}`, `unit_plural_fa = $${values.length}`);
      }
      if (sets.length === 0) return store.get(id);
      values.push(id);
      const res = await pool.query(`UPDATE system_tiers SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}`, values);
      return (res.rowCount ?? 0) > 0 ? store.get(id) : null;
    },

    async remove(id) {
      const used = await pool.query(`SELECT 1 FROM reservations WHERE tier = $1 LIMIT 1`, [id]);
      if (used.rowCount) return { ok: false, reason: "IN_USE" };
      const res = await pool.query(`DELETE FROM system_tiers WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0 ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
    },
  };
  return store;
}
