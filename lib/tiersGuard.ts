// Route helper: refreshes the live tier registry (prices, capacities, names) from the database.
// Returns an error Response when the database is unreachable, otherwise null:
//   const down = await refreshTiers(); if (down) return down;
import { storageFailure } from "./http";
import { ensureTiers } from "./storage/tierRegistry";

export async function refreshTiers(): Promise<Response | null> {
  try {
    await ensureTiers();
    return null;
  } catch (e) {
    return storageFailure(e);
  }
}
