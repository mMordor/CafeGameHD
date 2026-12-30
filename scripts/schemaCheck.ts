// Verifies that the tables in the database really have the columns the code uses.
// `CREATE TABLE IF NOT EXISTS` silently keeps an OLD table with the same name (for example one left
// by an earlier version of this project), so `npm run migrate` also runs this check and fails loudly
// instead of letting the site break later with "column ... does not exist".

// Keep in sync with db/schema.sql (tests/schema-check.test.ts guards against drift).
export const EXPECTED_COLUMNS: Record<string, string[]> = {
  system_tiers: [
    "id", "name", "capacity", "price_per_seat_hour", "is_active", "updated_at", "kind", "name_en", "unit_fa", "unit_plural_fa",
    "description", "specs", "theme_preset", "sort_order",
  ],
  reservations: [
    "id", "serial", "serial_active", "tier", "date", "start_hour", "hours", "seat_count", "name", "phone",
    "note", "status", "source", "created_by", "price_per_seat_hour", "total", "payment_expires_at",
    "kind", "package_id", "package_name", "daypass_tiers", "payment_status", "created_at", "updated_at",
  ],
  otp_verifications: ["id", "phone", "code_hash", "attempts", "expires_at", "verified_at", "consumed_at", "created_at"],
  gamenet_slides: [
    "id", "badge", "title", "description", "button_text", "button_link", "poster_url", "video_url", "sort_order", "is_active",
    "created_at", "updated_at",
  ],
  gamenet_news: [
    "id", "category", "color", "title", "summary", "link_text", "link_url", "published_at", "is_active",
    "created_at", "updated_at",
  ],
  gamenet_games: ["id", "title", "category", "description", "image_url", "video_url", "sort_order", "is_active", "created_at", "updated_at"],
  gamenet_events: [
    "id", "status", "game_name", "title", "description", "prize_pool", "capacity_total", "capacity_filled", "start_at",
    "accent", "button_text", "button_link", "registration", "is_active", "created_at", "updated_at",
  ],
  gamenet_event_registrations: [
    "id", "event_id", "name", "phone", "team_name", "status", "expires_at", "confirmed_at", "created_at", "updated_at",
  ],
  cafe_items: ["id", "category", "name", "price", "description", "sort_order", "is_active", "created_at", "updated_at"],
  daypass_packages: ["id", "name", "start_hour", "end_hour", "price", "tier_ids", "is_active", "sort_order", "created_at", "updated_at"],
  payments: ["id", "reservation_id", "provider", "amount", "status", "authority", "ref_id", "created_at", "paid_at", "updated_at"],
  media_files: ["id", "filename", "kind", "mime", "size", "complete", "created_at"],
  media_chunks: ["file_id", "idx", "data"],
  gamenet_videos: [
    "id", "title", "category", "source_url", "provider", "embed_url", "thumbnail_url", "duration", "views",
    "sort_order", "is_active", "created_at", "updated_at",
  ],
};

// actual: table → columns found in the database (a table that does not exist is simply absent).
export function missingColumns(actual: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [table, cols] of Object.entries(EXPECTED_COLUMNS)) {
    const have = new Set(actual[table] ?? []);
    const missing = cols.filter((c) => !have.has(c));
    if (missing.length > 0) out[table] = missing;
  }
  return out;
}

export function describeMissing(missing: Record<string, string[]>): string {
  const lines = Object.entries(missing).map(([t, c]) => `  - ${t}: ${c.join(", ")}`);
  return [
    "The database tables do not match db/schema.sql. Missing columns:",
    ...lines,
    "",
    "This usually means the database already contained tables from an OLDER version of the project",
    "(CREATE TABLE IF NOT EXISTS does not change existing tables).",
    "If the database holds no data you need, drop the old tables and run `npm run migrate` again:",
    "  DROP TABLE IF EXISTS payments, otp_verifications, reservations, system_tiers CASCADE;",
    "Otherwise add the missing columns by hand (or send the column list to whoever maintains the project).",
  ].join("\n");
}
