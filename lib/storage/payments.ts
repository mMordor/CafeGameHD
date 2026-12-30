// PostgreSQL implementation of PaymentStore (table payments).
import type { Pool } from "pg";
import type { Payment, PaymentSource, PaymentState } from "../payments/types";
import { isUuid } from "./content";
import { getPool } from "./pool";
import type { PaymentStore } from "./types";

const COLS = "id, reservation_id, provider, amount, status, authority, ref_id, created_at, paid_at";

function mapRow(r: Record<string, unknown>): Payment {
  return {
    id: String(r.id),
    reservationId: String(r.reservation_id),
    provider: String(r.provider) as PaymentSource,
    amount: Number(r.amount),
    status: String(r.status) as PaymentState,
    authority: String(r.authority),
    refId: String(r.ref_id),
    createdAt: new Date(r.created_at as Date).toISOString(),
    paidAt: r.paid_at ? new Date(r.paid_at as Date).toISOString() : null,
  };
}

export function createPostgresPaymentStore(pool: Pool = getPool()): PaymentStore {
  const one = async (sql: string, values: unknown[]): Promise<Payment | null> => {
    const { rows } = await pool.query(sql, values);
    return rows[0] ? mapRow(rows[0]) : null;
  };
  return {
    async create({ reservationId, provider, amount }) {
      return (await one(
        `INSERT INTO payments (reservation_id, provider, amount) VALUES ($1, $2, $3) RETURNING ${COLS}`,
        [reservationId, provider, amount]
      )) as Payment;
    },
    async get(id) {
      return isUuid(id) ? one(`SELECT ${COLS} FROM payments WHERE id = $1`, [id]) : null;
    },
    async setAuthority(id, authority) {
      await pool.query(`UPDATE payments SET authority = $2, updated_at = now() WHERE id = $1`, [id, authority]);
    },
    async markPaid(id, refId) {
      if (!isUuid(id)) return null;
      return one(
        `UPDATE payments SET status = 'paid', ref_id = $2, paid_at = now(), updated_at = now()
         WHERE id = $1 AND status = 'pending' RETURNING ${COLS}`,
        [id, refId]
      );
    },
    async markFailed(id) {
      if (!isUuid(id)) return null;
      return one(`UPDATE payments SET status = 'failed', updated_at = now() WHERE id = $1 AND status = 'pending' RETURNING ${COLS}`, [id]);
    },
    async markRefunded(id) {
      if (!isUuid(id)) return null;
      return one(`UPDATE payments SET status = 'refunded', updated_at = now() WHERE id = $1 AND status = 'paid' RETURNING ${COLS}`, [id]);
    },
    async latestForReservation(reservationId) {
      if (!isUuid(reservationId)) return null;
      return one(`SELECT ${COLS} FROM payments WHERE reservation_id = $1 ORDER BY created_at DESC LIMIT 1`, [reservationId]);
    },
    async listForReservation(reservationId) {
      if (!isUuid(reservationId)) return [];
      const { rows } = await pool.query(`SELECT ${COLS} FROM payments WHERE reservation_id = $1 ORDER BY created_at DESC`, [reservationId]);
      return rows.map(mapRow);
    },
  };
}
