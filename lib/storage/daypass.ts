// PostgreSQL implementation of DaypassStore (table daypass_packages).
import type { Pool } from "pg";
import type { DaypassPackage, PackageInput } from "../daypass";
import { isUuid } from "./content";
import { getPool } from "./pool";
import type { DaypassStore } from "./types";

const COLS = "id, name, start_hour, end_hour, price, tier_ids, is_active, sort_order";

function mapRow(r: Record<string, unknown>): DaypassPackage {
  return {
    id: String(r.id),
    name: String(r.name),
    startHour: Number(r.start_hour),
    endHour: Number(r.end_hour),
    price: Number(r.price), // BIGINT arrives as a string
    tierIds: (Array.isArray(r.tier_ids) ? r.tier_ids : []).map(String),
    active: Boolean(r.is_active),
    sortOrder: Number(r.sort_order),
  };
}

const COLUMN: Record<string, string> = {
  name: "name", startHour: "start_hour", endHour: "end_hour", price: "price", tierIds: "tier_ids", active: "is_active",
};

export function createPostgresDaypassStore(pool: Pool = getPool()): DaypassStore {
  const store: DaypassStore = {
    async list(opts = {}) {
      const where = opts.activeOnly ? "WHERE is_active" : "";
      const { rows } = await pool.query(`SELECT ${COLS} FROM daypass_packages ${where} ORDER BY sort_order, created_at`);
      return rows.map(mapRow);
    },

    async get(id) {
      if (!isUuid(id)) return null;
      const { rows } = await pool.query(`SELECT ${COLS} FROM daypass_packages WHERE id = $1`, [id]);
      return rows[0] ? mapRow(rows[0]) : null;
    },

    async create(input: PackageInput) {
      const { rows } = await pool.query(
        `INSERT INTO daypass_packages (name, start_hour, end_hour, price, tier_ids, is_active, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM daypass_packages))
         RETURNING ${COLS}`,
        [input.name, input.startHour, input.endHour, input.price, input.tierIds, input.active]
      );
      return mapRow(rows[0]);
    },

    async update(id, patch) {
      if (!isUuid(id)) return null;
      const sets: string[] = [];
      const values: unknown[] = [];
      for (const [key, value] of Object.entries(patch)) {
        const column = COLUMN[key];
        if (!column) continue;
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      }
      if (sets.length === 0) return store.get(id);
      values.push(id);
      const { rows } = await pool.query(
        `UPDATE daypass_packages SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length} RETURNING ${COLS}`,
        values
      );
      return rows[0] ? mapRow(rows[0]) : null;
    },

    async remove(id) {
      if (!isUuid(id)) return false;
      const res = await pool.query(`DELETE FROM daypass_packages WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0;
    },
  };
  return store;
}
