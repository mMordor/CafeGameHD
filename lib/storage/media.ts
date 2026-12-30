// PostgreSQL implementation of MediaStore (tables media_files + media_chunks, see lib/media.ts).
import type { Pool } from "pg";
import { chunkCount } from "../media";
import type { MediaKind } from "../media";
import { isUuid } from "./content";
import { getPool } from "./pool";
import type { MediaMeta, MediaStore } from "./types";

function mapMeta(r: Record<string, unknown>): MediaMeta {
  return {
    id: String(r.id),
    filename: String(r.filename),
    kind: r.kind ? (String(r.kind) as MediaKind) : null,
    mime: r.mime ? String(r.mime) : null,
    size: Number(r.size),
    complete: Boolean(r.complete),
  };
}

export function createPostgresMediaStore(pool: Pool = getPool()): MediaStore {
  return {
    async init(filename, size) {
      const { rows } = await pool.query(`INSERT INTO media_files (filename, size) VALUES ($1, $2) RETURNING id`, [filename, size]);
      return String(rows[0].id);
    },

    async getMeta(id) {
      if (!isUuid(id)) return null;
      const { rows } = await pool.query(`SELECT id, filename, kind, mime, size, complete FROM media_files WHERE id = $1`, [id]);
      return rows[0] ? mapMeta(rows[0]) : null;
    },

    async setKind(id, kind, mime) {
      await pool.query(`UPDATE media_files SET kind = $2, mime = $3 WHERE id = $1 AND NOT complete`, [id, kind, mime]);
    },

    // false when the file does not exist or is already complete.
    async putChunk(id, index, data) {
      if (!isUuid(id)) return false;
      const res = await pool.query(
        `INSERT INTO media_chunks (file_id, idx, data)
         SELECT $1, $2, $3 WHERE EXISTS (SELECT 1 FROM media_files WHERE id = $1 AND NOT complete)
         ON CONFLICT (file_id, idx) DO UPDATE SET data = EXCLUDED.data`,
        [id, index, data]
      );
      return (res.rowCount ?? 0) > 0;
    },

    async complete(id) {
      const meta = await this.getMeta(id);
      if (!meta) return { ok: false, reason: "NOT_FOUND" };
      if (!meta.kind || !meta.mime) return { ok: false, reason: "INCOMPLETE" };
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS n, COALESCE(SUM(length(data)), 0)::bigint AS bytes FROM media_chunks WHERE file_id = $1`,
        [id]
      );
      if (Number(rows[0].n) !== chunkCount(meta.size) || Number(rows[0].bytes) !== meta.size) return { ok: false, reason: "INCOMPLETE" };
      await pool.query(`UPDATE media_files SET complete = TRUE WHERE id = $1`, [id]);
      return { ok: true, meta: { ...meta, complete: true } };
    },

    async readChunk(id, index) {
      if (!isUuid(id)) return null;
      const { rows } = await pool.query(
        `SELECT data FROM media_chunks c JOIN media_files f ON f.id = c.file_id WHERE c.file_id = $1 AND c.idx = $2 AND f.complete`,
        [id, index]
      );
      return rows[0] ? (rows[0].data as Buffer) : null;
    },

    async remove(id) {
      if (!isUuid(id)) return false;
      const res = await pool.query(`DELETE FROM media_files WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    // Deletes (a) uploads that never finished (older than an hour) and (b) finished files that no
    // content refers to (older than 10 minutes, so a file just uploaded into a form that has not been
    // saved yet is not lost). `refs` are table/column constants from lib/gamenet/resources.ts.
    async prune(refs) {
      const unused = refs.map((r) => `AND NOT EXISTS (SELECT 1 FROM ${r.table} x WHERE position(f.id::text in x.${r.column}) > 0)`).join(" ");
      const { rows } = await pool.query(
        `DELETE FROM media_files f
         WHERE (NOT f.complete AND f.created_at < now() - interval '1 hour')
            OR (f.complete AND f.created_at < now() - interval '10 minutes' ${unused})
         RETURNING f.size`
      );
      return { removed: rows.length, bytes: rows.reduce((a, r) => a + Number(r.size), 0) };
    },

    async usage() {
      const { rows } = await pool.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(size), 0)::bigint AS bytes FROM media_files WHERE complete`);
      return { files: Number(rows[0].n), bytes: Number(rows[0].bytes) };
    },
  };
}
