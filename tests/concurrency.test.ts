// Concurrency on PostgreSQL: the advisory-lock + transaction design must make races impossible.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
import path from "node:path";

const { initTestDb, cleanDb, draft, db } = await import("./helpers");
await initTestDb();
const { getStore } = await import("../lib/storage");

test("12 parallel in-process bookings filling the last capacity: exactly one wins, no corruption", async () => {
  await cleanDb();
  const s = getStore();
  // 4 seats total; every competitor wants all 4 → only one can ever fit.
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => s.create(draft({ seatCount: 4, phone: `0912000${i}` }))));
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(results.filter((r) => !r.ok && r.code === "CONFLICT").length, 11);
  assert.equal((await s.list()).length, 1);
});

test("parallel bookings of different slots all succeed and get distinct serials", async () => {
  await cleanDb();
  const s = getStore();
  const results = await Promise.all(
    [1, 2, 3, 4].map((n) => s.create(draft({ seatCount: 1, startHour: 13 + n, hours: 1, phone: `09110${n}` })))
  );
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));
  const serials = results.map((r) => (r.ok ? r.reservation.serial : ""));
  assert.equal(new Set(serials).size, 4);
});

test("6 SEPARATE node processes racing for the last capacity: exactly one wins (advisory lock)", async () => {
  await cleanDb();
  const root = path.resolve(import.meta.dirname, "..");
  const run = (tag: string) =>
    new Promise<{ tag: string; ok: boolean; code: string | null }>((resolve, reject) => {
      execFile(
        process.execPath,
        ["--import", pathToFileURL(path.join(root, "scripts/register.mjs")).href, path.join(root, "tests/helpers/child-create.ts"), tag],
        { cwd: root, env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL } },
        (err, stdout, stderr) => (err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve(JSON.parse(stdout)))
      );
    });
  const results = await Promise.all(["1", "2", "3", "4", "5", "6"].map(run));
  assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
  assert.equal(results.filter((r) => r.code === "CONFLICT").length, 5, JSON.stringify(results));
  const pool = await db();
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM reservations`);
  assert.equal(rows[0].n, 1);
});
