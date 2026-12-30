// Keeps the in-memory tier registry (lib/config.ts) in step with the database. Server only.
// Call `await ensureTiers()` at the start of every request that validates or prices a booking.
// The database is read at most every TTL milliseconds per server instance; an admin change on
// this instance takes effect immediately (invalidateTiers), on others within the TTL.
import { setTiers } from "../config";
import { tierFromRow } from "../tiers";
import { getTierStore } from "./index";

const TTL_MS = 10_000;
let loadedAt = 0;
let inflight: Promise<void> | null = null;

export async function ensureTiers(force = false): Promise<void> {
  if (!force && Date.now() - loadedAt < TTL_MS) return;
  if (!inflight) {
    inflight = (async () => {
      const rows = await getTierStore().list();
      // An empty table (before the first `npm run migrate`) keeps the built-in defaults.
      if (rows.length > 0) setTiers(rows.map(tierFromRow));
      loadedAt = Date.now();
    })().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

export const invalidateTiers = () => {
  loadedAt = 0;
};
