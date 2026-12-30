// Server side of "is this daypass free on that date?" (reads the reservations of the date for every tier the packages
// include). Used by the public availability endpoint and by the booking itself.
import { getTier } from "./config";
import type { DaypassPackage, PackageBlocker } from "./daypass";
import { packageBlocker, packageFits } from "./daypass";
import type { Reservation } from "./domain/reservation";
import { getStore } from "./storage";
import { businessNow } from "./time";

export type PackageAvailability = { pkg: DaypassPackage; available: boolean; reason?: PackageBlocker | "FULL" };

export async function packageAvailability(date: string, packages: DaypassPackage[], staff = false): Promise<PackageAvailability[]> {
  const now = businessNow();
  const blockers = new Map(packages.map((p) => [p.id, packageBlocker(p, date, now, staff)] as const));

  // Read each needed tier once (a tier is shared by several packages).
  const tiers = [...new Set(packages.filter((p) => !blockers.get(p.id)).flatMap((p) => p.tierIds))];
  const store = getStore();
  const lists: Record<string, Reservation[]> = {};
  for (const tier of tiers) lists[tier] = await store.listBlocking(date, tier);

  return packages.map((pkg) => {
    const blocker = blockers.get(pkg.id) ?? null;
    if (blocker) return { pkg, available: false, reason: blocker };
    const fits = packageFits(pkg, date, lists, (tier) => getTier(tier).seats);
    return fits ? { pkg, available: true } : { pkg, available: false, reason: "FULL" };
  });
}
