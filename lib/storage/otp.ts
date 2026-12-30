// PostgreSQL implementation of OtpStore (otp_verifications table in db/schema.sql).
// The raw code is never stored — only its HMAC hash. Creating a new attempt consumes all
// previous unconsumed ones for the same phone, so only the newest code is ever valid.
import { randomUUID } from "node:crypto";
import { getPool } from "./pool";
import type { OtpRecord, OtpStore } from "./types";

const COLS = `id, phone, code_hash, attempts, expires_at, verified_at, consumed_at, created_at`;

type Row = Record<string, unknown>;

function mapRow(r: Row): OtpRecord {
  return {
    id: String(r.id),
    phone: String(r.phone),
    codeHash: String(r.code_hash),
    attempts: Number(r.attempts),
    expiresAt: new Date(r.expires_at as Date).toISOString(),
    verifiedAt: r.verified_at ? new Date(r.verified_at as Date).toISOString() : null,
    consumedAt: r.consumed_at ? new Date(r.consumed_at as Date).toISOString() : null,
    createdAt: new Date(r.created_at as Date).toISOString(),
  };
}

export function createPostgresOtpStore(): OtpStore {
  const pool = getPool();

  return {
    async create(input: { phone: string; codeHash: string; expiresAt: string }): Promise<OtpRecord> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Only the newest code for a phone counts. Old unverified attempts are deleted (the
        // schema CHECK forbids consumed_at without verified_at — consuming is for real verifications).
        await client.query(
          `DELETE FROM otp_verifications WHERE phone = $1 AND verified_at IS NULL AND consumed_at IS NULL`,
          [input.phone]
        );
        const { rows } = await client.query(
          `INSERT INTO otp_verifications (id, phone, code_hash, attempts, expires_at)
           VALUES ($1, $2, $3, 0, $4) RETURNING ${COLS}`,
          [randomUUID(), input.phone, input.codeHash, input.expiresAt]
        );
        await client.query("COMMIT");
        return mapRow(rows[0]);
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    async latestActive(phone: string): Promise<OtpRecord | null> {
      const { rows } = await pool.query(
        `SELECT ${COLS} FROM otp_verifications
         WHERE phone = $1 AND verified_at IS NULL AND consumed_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
        [phone]
      );
      return rows.length ? mapRow(rows[0]) : null;
    },

    async bumpAttempts(id: string): Promise<number> {
      const { rows } = await pool.query(
        `UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts`,
        [id]
      );
      return rows.length ? Number(rows[0].attempts) : 0;
    },

    async consume(id: string): Promise<void> {
      await pool.query(`UPDATE otp_verifications SET verified_at = now(), consumed_at = now() WHERE id = $1`, [id]);
    },
  };
}
