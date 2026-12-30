// PostgreSQL implementation of EventRegistrationStore (table gamenet_event_registrations).
// create() locks the event row (SELECT ... FOR UPDATE), so two visitors racing for the last place
// are serialized and exactly one wins. Pending registrations past their deadline are marked
// "expired" lazily inside that same transaction, which frees their places.
import type { Pool } from "pg";
import { registrationBlocker } from "../gamenet/registration";
import type { RegistrationStatus } from "../gamenet/registration";
import type { EventStatus } from "../gamenet/resources";
import { isUuid } from "./content";
import { getPool } from "./pool";
import type { EventRegistration, EventRegistrationStore } from "./types";

type Row = Record<string, unknown>;

const COLS = "id, event_id, name, phone, team_name, status, expires_at, confirmed_at, created_at";
const iso = (v: unknown) => new Date(v as Date).toISOString();

function mapRow(r: Row): EventRegistration {
  const expiresAt = iso(r.expires_at);
  let status = String(r.status) as RegistrationStatus;
  if (status === "pending" && expiresAt <= new Date().toISOString()) status = "expired"; // deadline passed, not swept yet
  return {
    id: String(r.id),
    eventId: String(r.event_id),
    name: String(r.name),
    phone: String(r.phone),
    teamName: String(r.team_name),
    status,
    expiresAt,
    confirmedAt: r.confirmed_at ? iso(r.confirmed_at) : null,
    createdAt: iso(r.created_at),
  };
}

export function createPostgresEventRegistrationStore(pool: Pool = getPool()): EventRegistrationStore {
  return {
    async create({ eventId, name, phone, teamName, holdMinutes }) {
      if (!isUuid(eventId)) return { ok: false, code: "NOT_FOUND" };
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const ev = await client.query(
          `SELECT is_active, registration, status, start_at, capacity_total, capacity_filled
           FROM gamenet_events WHERE id = $1 FOR UPDATE`,
          [eventId]
        );
        const e = ev.rows[0];
        if (!e) {
          await client.query("ROLLBACK");
          return { ok: false, code: "NOT_FOUND" };
        }

        // Free the places of registrations whose verification deadline has passed.
        await client.query(
          `UPDATE gamenet_event_registrations SET status = 'expired', updated_at = now()
           WHERE event_id = $1 AND status = 'pending' AND expires_at <= now()`,
          [eventId]
        );

        const ex = await client.query(
          `SELECT ${COLS} FROM gamenet_event_registrations
           WHERE event_id = $1 AND phone = $2 AND status IN ('pending', 'confirmed')`,
          [eventId, phone]
        );
        const existing = ex.rows[0] as Row | undefined;
        if (existing?.status === "confirmed") {
          await client.query("ROLLBACK");
          return { ok: false, code: "ALREADY_REGISTERED" };
        }

        const count = await client.query(
          `SELECT COUNT(*)::int AS n FROM gamenet_event_registrations
           WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
          [eventId]
        );
        // The visitor's own pending hold must not count against them when they retry.
        const spotsTaken = Number(e.capacity_filled) + Number(count.rows[0].n) - (existing ? 1 : 0);
        const blocker = registrationBlocker({
          isActive: Boolean(e.is_active),
          registration: String(e.registration),
          status: String(e.status) as EventStatus,
          startAt: iso(e.start_at),
          capacityTotal: e.capacity_total === null ? null : Number(e.capacity_total),
          spotsTaken,
        });
        if (blocker) {
          await client.query("ROLLBACK");
          return { ok: false, code: blocker };
        }

        let row: Row;
        if (existing) {
          const up = await client.query(
            `UPDATE gamenet_event_registrations
             SET name = $2, team_name = $3, expires_at = now() + ($4::int * interval '1 minute'), updated_at = now()
             WHERE id = $1 RETURNING ${COLS}`,
            [existing.id, name, teamName, holdMinutes]
          );
          row = up.rows[0];
        } else {
          const ins = await client.query(
            `INSERT INTO gamenet_event_registrations (event_id, name, phone, team_name, status, expires_at)
             VALUES ($1, $2, $3, $4, 'pending', now() + ($5::int * interval '1 minute')) RETURNING ${COLS}`,
            [eventId, name, phone, teamName, holdMinutes]
          );
          row = ins.rows[0];
        }
        await client.query("COMMIT");
        return { ok: true, registration: mapRow(row), renewed: Boolean(existing) };
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async findPending(eventId, id, phone) {
      if (!isUuid(eventId) || !isUuid(id)) return null;
      const { rows } = await pool.query(
        `SELECT ${COLS} FROM gamenet_event_registrations
         WHERE id = $1 AND event_id = $2 AND phone = $3 AND status = 'pending' AND expires_at > now()`,
        [id, eventId, phone]
      );
      return rows[0] ? mapRow(rows[0]) : null;
    },

    async confirm(eventId, id, phone) {
      if (!isUuid(eventId) || !isUuid(id)) return null;
      const { rows } = await pool.query(
        `UPDATE gamenet_event_registrations SET status = 'confirmed', confirmed_at = now(), updated_at = now()
         WHERE id = $1 AND event_id = $2 AND phone = $3 AND status = 'pending' AND expires_at > now()
         RETURNING ${COLS}`,
        [id, eventId, phone]
      );
      return rows[0] ? mapRow(rows[0]) : null;
    },

    async expire(id) {
      if (!isUuid(id)) return;
      await pool.query(
        `UPDATE gamenet_event_registrations SET status = 'expired', updated_at = now() WHERE id = $1 AND status = 'pending'`,
        [id]
      );
    },

    async cancel(eventId, id) {
      if (!isUuid(eventId) || !isUuid(id)) return null;
      const { rows } = await pool.query(
        `UPDATE gamenet_event_registrations SET status = 'cancelled', updated_at = now()
         WHERE id = $1 AND event_id = $2 AND status IN ('pending', 'confirmed') RETURNING ${COLS}`,
        [id, eventId]
      );
      return rows[0] ? mapRow(rows[0]) : null;
    },

    async listForEvent(eventId) {
      if (!isUuid(eventId)) return [];
      const { rows } = await pool.query(
        `SELECT ${COLS} FROM gamenet_event_registrations WHERE event_id = $1 ORDER BY created_at DESC`,
        [eventId]
      );
      return rows.map(mapRow);
    },
  };
}
