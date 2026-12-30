// PostgreSQL implementation of ContentStore (db/schema.sql, tables gamenet_*).
// SQL text is assembled ONLY from the constants in lib/gamenet/resources.ts (table and column
// names); every value goes through query parameters. Content volume is tiny and edited by one
// admin at a time, so no advisory lock is needed (unlike reservations); reorder uses a table lock.
import type { Pool } from "pg";
import { RESOURCES } from "../gamenet/resources";
import type { FieldSpec, ResourceDef } from "../gamenet/resources";
import { getPool } from "./pool";
import type { ContentRecord, ContentStore } from "./types";

type Row = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

const iso = (v: unknown): string => new Date(v as Date).toISOString();

function convert(f: FieldSpec, v: unknown): unknown {
  if (f.kind === "int" || f.kind === "readonlyInt") return v === null || v === undefined ? null : Number(v); // BIGINT arrives as a string
  if (f.kind === "datetime") return iso(v);
  return v === null || v === undefined ? "" : String(v);
}

function selectColumns(def: ResourceDef): string {
  const cols = ["id", ...def.fields.map((f) => (f.select ? `${f.select} AS ${f.column}` : f.column)), "is_active", "created_at", "updated_at"];
  if (def.manualOrder) cols.push("sort_order");
  return cols.join(", ");
}

function mapRow(def: ResourceDef, r: Row): ContentRecord {
  const out: ContentRecord = {
    id: String(r.id),
    isActive: Boolean(r.is_active),
    createdAt: iso(r.created_at),
    updatedAt: r.updated_at ? iso(r.updated_at) : null,
  };
  for (const f of def.fields) out[f.key] = convert(f, r[f.column]);
  if (def.manualOrder) out.sortOrder = Number(r.sort_order);
  return out;
}

export function createPostgresContentStore(pool: Pool = getPool()): ContentStore {
  const store: ContentStore = {
    async list(resource, opts = {}) {
      const def = RESOURCES[resource];
      const conditions: string[] = [];
      if (opts.activeOnly) {
        conditions.push("is_active");
        if (def.publicFilter) conditions.push(def.publicFilter);
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const limit = opts.activeOnly && def.publicLimit ? ` LIMIT ${Math.trunc(def.publicLimit)}` : "";
      const { rows } = await pool.query(`SELECT ${selectColumns(def)} FROM ${def.table} ${where} ORDER BY ${def.orderBy}${limit}`);
      return rows.map((r) => mapRow(def, r));
    },

    async get(resource, id) {
      if (!isUuid(id)) return null;
      const def = RESOURCES[resource];
      const { rows } = await pool.query(`SELECT ${selectColumns(def)} FROM ${def.table} WHERE id = $1`, [id]);
      return rows[0] ? mapRow(def, rows[0]) : null;
    },

    async create(resource, columns) {
      const def = RESOURCES[resource];
      const keys = Object.keys(columns);
      const names = [...keys];
      const placeholders = keys.map((_, i) => `$${i + 1}`);
      if (def.manualOrder) {
        // New items go to the end of the list.
        names.push("sort_order");
        placeholders.push(`COALESCE((SELECT MAX(sort_order) FROM ${def.table}), 0) + 1`);
      }
      // RETURNING id only: the select list may contain sub-queries (computed columns), so re-read it.
      const { rows } = await pool.query(
        `INSERT INTO ${def.table} (${names.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING id`,
        keys.map((k) => columns[k])
      );
      return (await store.get(resource, String(rows[0].id))) as ContentRecord;
    },

    async update(resource, id, columns) {
      if (!isUuid(id)) return null;
      const def = RESOURCES[resource];
      const keys = Object.keys(columns);
      if (keys.length === 0) return store.get(resource, id);
      const sets = keys.map((k, i) => `${k} = $${i + 1}`);
      const { rows } = await pool.query(
        `UPDATE ${def.table} SET ${sets.join(", ")}, updated_at = now() WHERE id = $${keys.length + 1} RETURNING id`,
        [...keys.map((k) => columns[k]), id]
      );
      return rows[0] ? store.get(resource, id) : null;
    },

    async remove(resource, id) {
      if (!isUuid(id)) return false;
      const def = RESOURCES[resource];
      const res = await pool.query(`DELETE FROM ${def.table} WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async reorder(resource, ids) {
      const def = RESOURCES[resource];
      if (!def.manualOrder || !ids.every(isUuid) || new Set(ids).size !== ids.length) return false;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`LOCK TABLE ${def.table} IN SHARE ROW EXCLUSIVE MODE`);
        const { rows } = await client.query(`SELECT id FROM ${def.table}`);
        const existing = new Set(rows.map((r) => String(r.id)));
        if (existing.size !== ids.length || !ids.every((id) => existing.has(id))) {
          await client.query("ROLLBACK");
          return false;
        }
        await client.query(
          `UPDATE ${def.table} AS t SET sort_order = v.ord::integer
           FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, ord) WHERE t.id = v.id`,
          [ids]
        );
        await client.query("COMMIT");
        return true;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    async incrementVideoViews(id) {
      if (!isUuid(id)) return null;
      const { rows } = await pool.query(
        `UPDATE ${RESOURCES.videos.table} SET views = views + 1 WHERE id = $1 AND is_active RETURNING views`,
        [id]
      );
      return rows[0] ? Number(rows[0].views) : null;
    },
  };
  return store;
}
