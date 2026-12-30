// PostgreSQL store behavior: capacity, serials, duplicates, phone limit, pending/expired sweep.
import test from "node:test";
import assert from "node:assert/strict";
import { allocateSerial, SERIAL_SPACE, formatSerial } from "../lib/domain/serial";
import { initTestDb, draft, db, cleanDb } from "./helpers";
import { getStore } from "../lib/storage";

await initTestDb();

test("create stores a reservation with a 4-digit serial, historical price and verification deadline", async () => {
  await cleanDb();
  const s = getStore();
  const r = await s.create(draft({ seatCount: 2, hours: 3 }));
  assert.ok(r.ok);
  if (r.ok) {
    assert.match(r.reservation.serial, /^\d{4}$/);
    assert.equal(r.reservation.seatCount, 2);
    assert.equal(r.reservation.total, 780000);
    assert.equal(r.reservation.pricePerSeat, 130000);
    assert.ok(r.reservation.paymentExpiresAt); // online bookings hold a verification deadline
  }
});

test("capacity is count-based: full slot conflicts, free room is fine, tiers and days are independent", async () => {
  await cleanDb();
  const s = getStore();
  assert.ok((await s.create(draft({ seatCount: 2, startHour: 18, hours: 2, phone: "0911" }))).ok);

  const over = await s.create(draft({ seatCount: 3, startHour: 19, hours: 1, phone: "0912" }));
  assert.equal(over.ok, false);
  if (!over.ok && over.code === "CONFLICT") assert.equal((over as { seats?: unknown }).seats, undefined);

  const fit = await s.create(draft({ seatCount: 2, startHour: 18, hours: 1, phone: "0913" }));
  assert.ok(fit.ok); // 2 + 2 = 4 = capacity

  assert.ok((await s.create(draft({ tier: "pro", seatCount: 1, startHour: 18, hours: 2, phone: "0915" }))).ok);
  assert.ok((await s.create(draft({ seatCount: 1, date: "2031-01-11", startHour: 18, hours: 2, phone: "0916" }))).ok);
});

test("adjacent bookings (end == start) do not conflict", async () => {
  await cleanDb();
  const s = getStore();
  assert.ok((await s.create(draft({ seatCount: 4, startHour: 18, hours: 2, phone: "0911" }))).ok);
  const second = await s.create(draft({ seatCount: 4, date: "2031-01-12", startHour: 20, hours: 1, phone: "0912" }));
  assert.ok(second.ok); // capacity is per day; adjacency tested on same day below
  const overlap = await s.create(draft({ seatCount: 1, startHour: 19, hours: 1, phone: "0913" }));
  assert.equal(overlap.ok, false); // 18-20 overlaps 19
  const adjacent = await s.create(draft({ seatCount: 4, startHour: 20, hours: 2, phone: "0914" }));
  assert.ok(adjacent.ok); // starts exactly when the first ends
});

test("cancelled / no_show / completed release seats; reinstating re-checks conflicts", async () => {
  await cleanDb();
  const s = getStore();
  const first = await s.create(draft({ seatCount: 4, phone: "0911" }));
  assert.ok(first.ok);
  if (!first.ok) return;
  assert.equal((await s.create(draft({ seatCount: 1, phone: "0912" }))).ok, false); // full

  assert.ok((await s.update(first.reservation.id, () => ({ patch: { status: "cancelled" } }))).ok);
  assert.equal((await s.listBlocking("2031-01-10", "standard")).length, 0);

  const second = await s.create(draft({ seatCount: 4, phone: "0912" })); // capacity free again
  assert.ok(second.ok);

  // Reinstating the first must fail: the slot is full again.
  const back = await s.update(first.reservation.id, () => ({ patch: { status: "confirmed" } }));
  assert.equal(back.ok, false);
  if (!back.ok) assert.equal(back.code, "CONFLICT");

  if (second.ok) {
    assert.ok((await s.update(second.reservation.id, () => ({ patch: { status: "no_show" } }))).ok);
    assert.equal((await s.listBlocking("2031-01-10", "standard")).length, 0);
    assert.ok((await s.update(first.reservation.id, () => ({ patch: { status: "confirmed" } }))).ok);
  }
});

test("editing into a taken slot is rejected and leaves the booking unchanged", async () => {
  await cleanDb();
  const s = getStore();
  const a = await s.create(draft({ seatCount: 3, startHour: 18, hours: 1, phone: "0911" }));
  const b = await s.create(draft({ seatCount: 1, startHour: 18, hours: 1, phone: "0912" }));
  assert.ok(a.ok && b.ok);
  if (!(a.ok && b.ok)) return;
  const moved = await s.update(b.reservation.id, () => ({ patch: { seatCount: 2, startHour: 18, hours: 1 } }));
  assert.equal(moved.ok, false); // 3 (a) + 2 > 4 at hour 18
  const list = await s.list();
  const unchanged = list.find((r) => r.id === b.reservation.id)!;
  assert.equal(unchanged.seatCount, 1);
  assert.equal(unchanged.startHour, 18);
});

test("update returns NOT_FOUND for unknown ids; decide() errors pass through", async () => {
  await cleanDb();
  const s = getStore();
  assert.equal((await s.update("00000000-0000-0000-0000-000000000000", () => ({ patch: {} }))).ok, false);
  const c = await s.create(draft());
  if (c.ok) {
    const e = await s.update(c.reservation.id, () => ({ error: { code: "INVALID_TRANSITION", message: "x" } }));
    assert.equal(e.ok, false);
    if (!e.ok) assert.equal(e.code, "INVALID_TRANSITION");
  }
});

test("exact duplicate submissions are detected (same phone, slot and count); per-phone limit is enforced", async () => {
  await cleanDb();
  const s = getStore();
  assert.ok((await s.create(draft({ seatCount: 1 }), { maxActivePerPhone: 3 })).ok);
  const dup = await s.create(draft({ seatCount: 1 }), { maxActivePerPhone: 3 });
  assert.equal(dup.ok, false);
  if (!dup.ok) {
    assert.equal(dup.code, "DUPLICATE");
    if (dup.code === "DUPLICATE") assert.ok(dup.reservation); // carries the existing booking
  }
  assert.ok((await s.create(draft({ seatCount: 2 }), { maxActivePerPhone: 3 })).ok); // different count = not duplicate
  assert.ok((await s.create(draft({ seatCount: 1, date: "2031-01-11" }), { maxActivePerPhone: 3 })).ok);
  const limit = await s.create(draft({ seatCount: 1, date: "2031-01-12" }), { maxActivePerPhone: 3 });
  assert.equal(limit.ok, false);
  if (!limit.ok) assert.equal(limit.code, "PHONE_LIMIT");
  // staff bookings are not limited
  assert.ok((await s.create(draft({ seatCount: 1, date: "2031-01-12" }), {})).ok);
});

test("serials are unique among active bookings", async () => {
  await cleanDb();
  const s = getStore();
  const serials: string[] = [];
  for (let i = 1; i <= 6; i++) {
    const r = await s.create(draft({ seatCount: 1, date: "2031-01-1" + i, phone: `09120${i}` }));
    assert.ok(r.ok);
    if (r.ok) serials.push(r.reservation.serial);
  }
  assert.equal(new Set(serials).size, 6);
});

test("a serial is reusable once its booking is cancelled", async () => {
  await cleanDb();
  const s = getStore();
  const a = await s.create(draft({ seatCount: 1, date: "2031-01-10", phone: "0911" }));
  assert.ok(a.ok);
  if (!a.ok) return;
  const serial = a.reservation.serial;
  await s.update(a.reservation.id, () => ({ patch: { status: "cancelled" } }));

  // Booking b now takes the freed serial (deterministic via direct SQL — the allocator is random).
  const pool = await db();
  const b = await s.create(draft({ seatCount: 1, date: "2031-01-11", phone: "0912" }));
  assert.ok(b.ok);
  if (!b.ok) return;
  await pool.query(`UPDATE reservations SET serial = $1 WHERE id = $2`, [serial, b.reservation.id]);

  // Reinstating a must NOT create a second ACTIVE booking with that serial: the store re-allocates.
  const back = await s.update(a.reservation.id, () => ({ patch: { status: "confirmed" } }));
  assert.ok(back.ok);
  if (!back.ok) return;
  assert.notEqual(back.reservation.serial, serial);
  const active = (await s.list()).filter((r) => r.status === "confirmed");
  assert.equal(new Set(active.map((r) => r.serial)).size, active.length);
});

test("pure allocator: never returns a used value, returns null when all 10,000 are used", () => {
  const used = new Set<string>();
  for (let i = 0; i < SERIAL_SPACE - 1; i++) used.add(formatSerial(i));
  assert.equal(allocateSerial(used, () => 5), "9999"); // only one left, found by scanning
  used.add("9999");
  assert.equal(allocateSerial(used), null);
});

test("when every serial is active the store refuses to create a booking (no duplicate is issued)", async () => {
  await cleanDb();
  const pool = await db();
  // 10,000 active (future, confirmed) bookings consume the whole serial space.
  await pool.query(
    `INSERT INTO reservations (serial, tier, date, start_hour, hours, seat_count, name, phone, note, status, source, price_per_seat_hour, total)
     SELECT lpad(g::text, 4, '0'), 'pro', '2031-06-01', 10 + (g % 12), 1, 1, 'Seed', '', '', 'confirmed', 'phone', 140000, 140000
     FROM generate_series(0, 9999) g`
  );
  const s = getStore();
  const r = await s.create(draft({ tier: "standard", seatCount: 1, date: "2032-05-05", startHour: 10, hours: 1, phone: "0999" }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.code, "SERIAL_EXHAUSTED");
  assert.equal((await s.list()).length, SERIAL_SPACE);
  await pool.query(`DELETE FROM reservations WHERE name = 'Seed'`);
});

test("pending holds capacity until the sweep expires it, then everything is released", async () => {
  const pool = await db();
  await cleanDb();
  const s = getStore();
  const p = await s.create(draft({ seatCount: 4, phone: "0911" }, { status: "pending" }));
  assert.ok(p.ok);
  if (!p.ok) return;
  assert.equal(p.reservation.status, "pending");
  // pending is seat-holding: the slot looks full
  assert.equal((await s.create(draft({ seatCount: 1, phone: "0912" }))).ok, false);

  // Let the verification deadline pass, then trigger the lazy sweep with any store call.
  await pool.query(`UPDATE reservations SET payment_expires_at = now() - interval '1 minute' WHERE id = $1`, [p.reservation.id]);
  const list = await s.list();
  const swept = list.find((r) => r.id === p.reservation.id)!;
  assert.equal(swept.status, "expired");

  // Capacity and the serial are free again.
  const again = await s.create(draft({ seatCount: 4, phone: "0912" }));
  assert.ok(again.ok);
});

test("ended bookings release their serial on the next store operation", async () => {
  const pool = await db();
  await cleanDb();
  const s = getStore();
  const r = await s.create(draft({ seatCount: 1, phone: "0911" }));
  assert.ok(r.ok);
  if (!r.ok) return;
  // Force the booking into the past (business clock decides "ended").
  await pool.query(`UPDATE reservations SET date = '2020-01-01', status = 'confirmed' WHERE id = $1`, [r.reservation.id]);
  await s.list(); // sweep clears serial_active
  const { rows } = await pool.query(`SELECT serial_active FROM reservations WHERE id = $1`, [r.reservation.id]);
  assert.equal(rows[0].serial_active, false);
});
