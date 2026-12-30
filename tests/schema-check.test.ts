// The migration's schema check: detects an old table that lacks columns the code needs, and the
// expected-column list stays in sync with db/schema.sql.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXPECTED_COLUMNS, describeMissing, missingColumns } from "../scripts/schemaCheck";

test("missingColumns: a complete database passes, an old reservations table is reported", () => {
  assert.deepEqual(missingColumns({ ...EXPECTED_COLUMNS }), {});
  const old = { ...EXPECTED_COLUMNS, reservations: EXPECTED_COLUMNS.reservations.filter((c) => c !== "payment_expires_at") };
  assert.deepEqual(missingColumns(old), { reservations: ["payment_expires_at"] });
  const msg = describeMissing(missingColumns(old));
  assert.match(msg, /reservations: payment_expires_at/);
  assert.match(msg, /DROP TABLE IF EXISTS/);
});

test("missingColumns: a table that does not exist at all is reported as fully missing", () => {
  const { otp_verifications, ...rest } = EXPECTED_COLUMNS;
  void otp_verifications;
  assert.deepEqual(missingColumns(rest), { otp_verifications: EXPECTED_COLUMNS.otp_verifications });
});

test("every expected column is defined in db/schema.sql inside its own CREATE TABLE", () => {
  const sql = readFileSync("db/schema.sql", "utf8");
  for (const [table, cols] of Object.entries(EXPECTED_COLUMNS)) {
    const start = sql.indexOf(`CREATE TABLE IF NOT EXISTS ${table} (`);
    assert.ok(start >= 0, `${table} is created in schema.sql`);
    const end = sql.indexOf("\n);", start);
    const block = sql.slice(start, end);
    for (const c of cols) assert.match(block, new RegExp(`^\\s*${c}\\s`, "m"), `${table}.${c}`);
  }
});
