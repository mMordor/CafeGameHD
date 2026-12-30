// PostgreSQL implementation of ReservationStore (db/schema.sql is the source of truth).
//
// Concurrency model: every mutating operation runs inside one transaction that first takes a
// SINGLE advisory lock (`pg_advisory_xact_lock`). Booking volume is tiny (one venue), so a global
// lock is the simplest way to make capacity checks, duplicate checks, the per-phone limit and
// serial allocation race-free. Do NOT remove it without replacing it with per-(date,tier) locks
// AND a global serial lock.
//
// The sweep: unverified "pending" bookings past their deadline and finished bookings release their capacity/serial lazily
// at the start of every store call, using the BUSINESS clock (not the DB clock).
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { NewReservation, Reservation } from "../domain/reservation";
import { activeSerials, canReserve, isBlocking, occupiedTiers } from "../domain/reservation";
import { allocateSerial } from "../domain/serial";
import type { Status, TierId } from "../config";
import { businessNow, type NowInfo } from "../time";
import { getPool } from "./pool";
import { StorageError } from "./types";
import type { CreateOptions, CreateResult, ListFilter, ReservationStore, UpdateDecision, UpdateResult } from "./types";

// Any stable 64-bit key works; hashtext maps it into the bigint key space.
const LOCK_KEY = "gamezone:reservations:v1";

const COLS = `id, serial, serial_active, tier, to_char(date, 'YYYY-MM-DD') AS date, start_hour, hours,
  seat_count, name, phone, note, status, source, created_by, price_per_seat_hour, total,
  payment_expires_at, kind, package_id, package_name, daypass_tiers, payment_status, created_at, updated_at`;

type Row = Record<string, unknown>;

function mapRow(r: Row): Reservation {
  return {
    id: String(r.id),
    serial: String(r.serial),
    tier: r.tier as TierId,
    seatCount: Number(r.seat_count),
    date: String(r.date),
    startHour: Number(r.start_hour),
    hours: Number(r.hours),
    name: String(r.name),
    phone: String(r.phone),
    note: String(r.note),
    status: r.status as Status,
    source: r.source as Reservation["source"],
    createdBy: r.created_by ? String(r.created_by) : undefined,
    pricePerSeat: Number(r.price_per_seat_hour),
    total: Number(r.total),
    paymentExpiresAt: r.payment_expires_at ? new Date(r.payment_expires_at as Date).toISOString() : null,
    kind: (r.kind ?? "hourly") as Reservation["kind"],
    packageId: r.package_id ? String(r.package_id) : null,
    packageName: String(r.package_name ?? ""),
    daypassTiers: (Array.isArray(r.daypass_tiers) ? r.daypass_tiers : []) as TierId[],
    paymentStatus: (r.payment_status ?? "none") as Reservation["paymentStatus"],
    createdAt: new Date(r.created_at as Date).toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at as Date).toISOString() : undefined,
  };
}

// Releases capacity/serial that no longer need to be held. Idempotent and cheap (two narrow
// UPDATEs). Runs OUTSIDE transactions (autocommit on the pool) so a later ROLLBACK can never
// undo it.
async function sweep(client: PoolClient | Pool, now: NowInfo): Promise<void> {
  await client.query(
    `UPDATE reservations SET status = 'expired', serial_active = FALSE, updated_at = now()
     WHERE status IN ('pending', 'awaiting_payment') AND payment_expires_at IS NOT NULL AND payment_expires_at < now()`
  );
  await client.query(
    `UPDATE reservations SET serial_active = FALSE, updated_at = now()
     WHERE serial_active AND (
       status NOT IN ('pending', 'awaiting_payment', 'confirmed', 'checked_in')
       OR date < $1
       OR (date = $1 AND start_hour + hours <= $2)
     )`,
    [now.date, now.hour]
  );
}

// The lazy sweep entry point used by every public store method (plain pool, no transaction).
async function runSweep(now: NowInfo): Promise<void> {
  await sweep(getPool(), now);
}

async function lock(client: PoolClient): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [LOCK_KEY]);
}

function draftParams(d: NewReservation, extra: { id: string; serial: string; createdAt: string }): unknown[] {
  return [
    extra.id,
    extra.serial,
    d.tier,
    d.date,
    d.startHour,
    d.hours,
    d.seatCount,
    d.name,
    d.phone,
    d.note,
    d.status,
    d.source,
    d.createdBy ?? null,
    d.pricePerSeat,
    d.total,
    d.paymentExpiresAt,
    extra.createdAt,
    d.kind ?? "hourly",
    d.packageId ?? null,
    d.packageName ?? "",
    d.daypassTiers ?? [],
    d.paymentStatus ?? "none",
  ];
}

const INSERT_SQL = `INSERT INTO reservations
  (id, serial, tier, date, start_hour, hours, seat_count, name, phone, note, status, source,
   created_by, price_per_seat_hour, total, payment_expires_at, created_at,
   kind, package_id, package_name, daypass_tiers, payment_status)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
  RETURNING ${COLS}`;

// Blocking reservations of a date that occupy `tier`: bookings of that tier and daypass bookings that include it.
const OCCUPYING = `date = $1 AND (tier = $2 OR $2 = ANY(daypass_tiers))`;

function candidateOf(r: { tier: string; date: string; startHour: number; seatCount: number; hours: number }) {
  return { tier: r.tier as TierId, date: r.date, startHour: r.startHour, seatCount: r.seatCount, hours: r.hours };
}

// Number of devices of a tier, read from the database (the admin can change it at any time).
async function tierCapacity(client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: any[] }> }, tier: string): Promise<number> {
  const { rows } = await client.query(`SELECT capacity FROM system_tiers WHERE id = $1`, [tier]);
  return rows[0] ? Number(rows[0].capacity) : 0;
}

export function createPostgresStore(): ReservationStore {
  const pool = getPool();

  const store: ReservationStore = {
    kind: "postgres",

    async list(filter: ListFilter = {}): Promise<Reservation[]> {
      await runSweep(businessNow());
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (filter.date) { params.push(filter.date); clauses.push(`date = $${params.length}`); }
      if (filter.tier) { params.push(filter.tier); clauses.push(`(tier = $${params.length} OR $${params.length} = ANY(daypass_tiers))`); }
      if (filter.status) { params.push(filter.status); clauses.push(`status = $${params.length}`); }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const { rows } = await pool.query(`SELECT ${COLS} FROM reservations ${where} ORDER BY date, start_hour, tier`, params);
      return rows.map(mapRow);
    },

    async listBlocking(date: string, tier: string): Promise<Reservation[]> {
      await runSweep(businessNow());
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await lock(client);
        const { rows } = await client.query(
          `SELECT ${COLS} FROM reservations WHERE ${OCCUPYING} AND status IN ('pending','awaiting_payment','confirmed','checked_in')`,
          [date, tier]
        );
        await client.query("COMMIT");
        return rows.map(mapRow);
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    async getById(id: string): Promise<Reservation | null> {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
      await runSweep(businessNow());
      const { rows } = await pool.query(`SELECT ${COLS} FROM reservations WHERE id = $1`, [id]);
      return rows.length ? mapRow(rows[0]) : null;
    },

    async findActiveBySerial(serial: string, phone: string): Promise<Reservation | null> {
      await runSweep(businessNow());
      const { rows } = await pool.query(
        `SELECT ${COLS} FROM reservations
         WHERE serial = $1 AND phone = $2 AND source = 'online' AND serial_active
         LIMIT 1`,
        [serial, phone]
      );
      return rows.length ? mapRow(rows[0]) : null;
    },

    async create(draft: NewReservation, options: CreateOptions = {}): Promise<CreateResult> {
      const now = businessNow();
      await runSweep(now);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await lock(client);

        const { rows } = await client.query(`SELECT ${COLS} FROM reservations WHERE ${OCCUPYING}`, [draft.date, draft.tier]);
        const list = rows.map(mapRow);

        // 1. Capacity: every requested hour must fit. A daypass needs a free device in EVERY tier it includes.
        for (const tier of occupiedTiers(draft)) {
          const tierList =
            tier === draft.tier
              ? list
              : (await client.query(`SELECT ${COLS} FROM reservations WHERE ${OCCUPYING}`, [draft.date, tier])).rows.map(mapRow);
          const capacity = await tierCapacity(client, tier);
          if (!canReserve({ ...candidateOf(draft), tier }, tierList, capacity)) {
            await client.query("ROLLBACK");
            return { ok: false, code: "CONFLICT" };
          }
        }

        // 2. Duplicate: same phone already holds an identical active booking (staff may skip the phone).
        if (draft.phone) {
          const dup = list.find(
            (r) =>
              r.phone === draft.phone &&
              isBlocking(r) &&
              r.startHour === draft.startHour &&
              r.hours === draft.hours &&
              r.seatCount === draft.seatCount &&
              (r.kind ?? "hourly") === (draft.kind ?? "hourly")
          );
          if (dup) {
            await client.query("ROLLBACK");
            return { ok: false, code: "DUPLICATE", reservation: dup };
          }
        }

        // 3. Per-phone cap on active (non-ended) bookings.
        if (draft.phone && options.maxActivePerPhone != null) {
          const { rows: ph } = await client.query(
            `SELECT count(*)::int AS n FROM reservations
             WHERE phone = $1 AND status IN ('pending','awaiting_payment','confirmed','checked_in')
               AND (date > $2 OR (date = $2 AND start_hour + hours > $3))`,
            [draft.phone, now.date, now.hour]
          );
          if (ph[0].n >= options.maxActivePerPhone) {
            await client.query("ROLLBACK");
            return { ok: false, code: "PHONE_LIMIT" };
          }
        }

        // 4. Serial: unique among serial_active rows; insert may still race, so retry on 23505.
        const serials = activeSerials(list, now);
        const { rows: usedRows } = await client.query(`SELECT serial FROM reservations WHERE serial_active`);
        for (const u of usedRows) serials.add(String(u.serial));

        for (let attempt = 0; attempt < 8; attempt++) {
          const serial = allocateSerial(serials);
          if (!serial) {
            await client.query("ROLLBACK");
            return { ok: false, code: "SERIAL_EXHAUSTED" };
          }
          const id = randomUUID();
          const createdAt = new Date().toISOString();
          try {
            const inserted = await client.query(INSERT_SQL, draftParams(draft, { id, serial, createdAt }));
            await client.query("COMMIT");
            return { ok: true, reservation: mapRow(inserted.rows[0]) };
          } catch (e) {
            const code = (e as { code?: string }).code;
            if (code === "23505") {
              // Another transaction grabbed this serial between our check and insert: retry fresh.
              serials.add(serial);
              await client.query("ROLLBACK");
              await client.query("BEGIN");
              await lock(client);
              continue;
            }
            throw e;
          }
        }
        await client.query("ROLLBACK");
        return { ok: false, code: "SERIAL_EXHAUSTED" };
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    async update(id: string, decide: (current: Reservation) => UpdateDecision): Promise<UpdateResult> {
      const now = businessNow();
      await runSweep(now);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await lock(client);
        const cur = await client.query(`SELECT ${COLS} FROM reservations WHERE id = $1 FOR UPDATE`, [id]);
        if (cur.rows.length === 0) {
          await client.query("ROLLBACK");
          return { ok: false, code: "NOT_FOUND", message: "رزرو پیدا نشد." };
        }
        const current = mapRow(cur.rows[0]);

        const decision = decide(current);
        if ("error" in decision) {
          await client.query("ROLLBACK");
          return { ok: false, code: decision.error.code, message: decision.error.message };
        }

        // id / serial / createdAt are pinned; the decision callback cannot change them.
        const next: Reservation = { ...current, ...decision.patch, id: current.id, serial: current.serial, createdAt: current.createdAt };
        // Keep the pricing invariant (mirrors the DB CHECK): total = pricePerSeat x seatCount x hours.
        // A daypass has ONE fixed price: its total is the package price, not a rate times hours.
        if (next.kind !== "daypass") next.total = next.pricePerSeat * next.seatCount * next.hours;

        // Re-check capacity when the reservation still holds seats: compare against all OTHER
        // reservations of the same date + tier (the stored row of this id is excluded via ignoreId).
        if (isBlocking(next)) {
          for (const tier of occupiedTiers(next)) {
            const capacity = await tierCapacity(client, tier);
            const others = await client.query(`SELECT ${COLS} FROM reservations WHERE ${OCCUPYING}`, [next.date, tier]);
            if (!canReserve({ ...candidateOf(next), tier }, others.rows.map(mapRow), capacity, next.id)) {
              await client.query("ROLLBACK");
              return { ok: false, code: "CONFLICT", message: "این سیستم/کنسول‌ها در زمان انتخابی قبلاً رزرو شده‌اند." };
            }
          }
        }

        // Release the serial when the reservation stops holding seats or has ended.
        const serialActive =
          isBlocking(next) && !(next.date < now.date || (next.date === now.date && next.startHour + next.hours <= now.hour));
        let serial = next.serial;
        if (serialActive) {
          // When reinstating (e.g. cancelled -> confirmed) the old serial may have been reused meanwhile.
          const clash = await client.query(`SELECT 1 FROM reservations WHERE serial = $1 AND serial_active AND id <> $2 LIMIT 1`, [
            serial,
            next.id,
          ]);
          if (clash.rows.length > 0) {
            const { rows: usedRows } = await client.query(`SELECT serial FROM reservations WHERE serial_active`);
            const used = new Set(usedRows.map((u) => String(u.serial)));
            const allocated = allocateSerial(used);
            if (!allocated) {
              await client.query("ROLLBACK");
              return { ok: false, code: "SERIAL_EXHAUSTED", message: "ظرفیت کدهای رزرو موقتاً تکمیل است." };
            }
            serial = allocated;
          }
        }

        const saved = await client.query(
          `UPDATE reservations SET tier = $2, date = $3, start_hour = $4, hours = $5, seat_count = $6,
             name = $7, phone = $8, note = $9, status = $10, source = $11, created_by = $12,
             price_per_seat_hour = $13, total = $14, payment_expires_at = $15,
             serial = $16, serial_active = $17, payment_status = $18, updated_at = now()
           WHERE id = $1 RETURNING ${COLS}`,
          [
            next.id, next.tier, next.date, next.startHour, next.hours, next.seatCount,
            next.name, next.phone, next.note, next.status, next.source, next.createdBy ?? null,
            next.pricePerSeat, next.total, next.paymentExpiresAt,
            serial, serialActive, next.paymentStatus ?? "none",
          ]
        );
        await client.query("COMMIT");
        return { ok: true, reservation: mapRow(saved.rows[0]) };
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    async remove(id: string): Promise<boolean> {
      const { rowCount } = await pool.query(`DELETE FROM reservations WHERE id = $1`, [id]);
      return rowCount === 1;
    },
  };

  return store;
}
