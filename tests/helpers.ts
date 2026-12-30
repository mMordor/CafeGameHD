// Shared test setup. Every DB-backed test file calls `await initTestDb()` at load time.
// Requirements: TEST_DATABASE_URL points to a SCRATCH PostgreSQL database — the helper refuses
// to run when it equals DATABASE_URL (so tests can never wipe production data).
// Test files are executed with --test-concurrency=1, so the truncate between files is race-free.
import { readFileSync } from "node:fs";
import path from "node:path";
import { draftFromInput } from "../lib/domain/booking";
import type { BookingInput } from "../lib/validate";
import { TEST_TIERS } from "./helpers/testTiers";
import type { Source, Status } from "../lib/config";

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Point it at a scratch PostgreSQL database (never the real one)."
    );
  }
  if (url === process.env.DATABASE_URL?.trim()) {
    throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL — refusing to test against real data.");
  }
  return url;
}

let ready: Promise<void> | null = null;

export function initTestDb(): Promise<void> {
  if (!ready) ready = setup();
  return ready;
}

async function setup(): Promise<void> {
  // Must run before any module reads process.env (lib/config.ts reads it at import time).
  process.env.DATABASE_URL = testDatabaseUrl();
  // Re-import pool/store singletons AFTER the env is set.
  const { getPool, resetPool } = await import("../lib/storage/pool");
  const { resetStores } = await import("../lib/storage/index");
  resetStores();
  resetPool();
  const pool = getPool();
  const schema = readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
  await pool.query(schema);
  await truncateAll(pool);
  // Seed tiers (reservations.reference requires the tier rows).
  for (const t of TEST_TIERS) {
    await pool.query(
      `INSERT INTO system_tiers (id, name, name_en, kind, unit_fa, unit_plural_fa, description, price_per_seat_hour, capacity, specs, theme_preset, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, TRUE, $12)
       ON CONFLICT (id) DO UPDATE SET capacity = EXCLUDED.capacity, price_per_seat_hour = EXCLUDED.price_per_seat_hour`,
      [t.id, t.nameFa, t.nameEn, t.kind, t.unitFa, t.unitPluralFa, t.description, t.pricePerSeatHour, t.seats, JSON.stringify(t.specs), t.themePreset, t.sortOrder]
    );
  }
}

async function truncateAll(pool: import("pg").Pool) {
  await pool.query(
    "TRUNCATE payments, reservations, daypass_packages, otp_verifications, system_tiers, gamenet_slides, gamenet_news, gamenet_games, gamenet_events, gamenet_event_registrations, gamenet_videos, cafe_items, media_files, media_chunks"
  );
}

// Wipes booking data so each test starts from an empty database (tiers are re-seeded by initTestDb
// and never touched by this — tests only wipe business tables). Also resets in-memory rate-limit
// buckets, which would otherwise leak between tests in the same process.
export async function cleanDb(): Promise<void> {
  const { resetAll } = await import("../lib/rateLimit");
  resetAll();
  const pool = await db();
  await pool.query("TRUNCATE payments, reservations, otp_verifications");
}

// Wipes the gamenet page content (slides, news, games, events, videos).
export async function cleanContent(): Promise<void> {
  const pool = await db();
  await pool.query("TRUNCATE gamenet_slides, gamenet_news, gamenet_games, gamenet_events, gamenet_event_registrations, gamenet_videos, cafe_items, media_files, media_chunks");
}

// Direct SQL access for tests that need to plant or inspect rows (a separate short-lived client
// on DATABASE_URL, which initTestDb pointed at the scratch database).
let _pool: import("pg").Pool | null = null;
export async function db(): Promise<import("pg").Pool> {
  if (_pool) return _pool;
  const m = await import("pg");
  _pool = new m.Pool({ connectionString: process.env.DATABASE_URL });
  return _pool;
}

// ---- booking factories ----------------------------------------------------------------------

export const input = (over: Partial<BookingInput> = {}): BookingInput => ({
  tier: "standard",
  seatCount: 1,
  date: "2031-01-10",
  startHour: 18,
  hours: 2,
  name: "Test User",
  phone: "09120000001",
  note: "",
  ...over,
});

export const draft = (
  over: Partial<BookingInput> = {},
  opts: { source?: Source; status?: Status } = {}
) => draftFromInput(input(over), { source: opts.source ?? "online", status: opts.status ?? "confirmed" });
