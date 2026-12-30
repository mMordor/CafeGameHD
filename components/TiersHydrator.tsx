"use client";

import { setTiers } from "@/lib/config";
import type { Tier } from "@/lib/config";

// The tiers (names, prices, number of devices, specs) are managed in the admin dashboard and read from
// the database by the server page, which hands them over here BEFORE the components that use
// TIERS / getTier() render (siblings render in order, on the server and in the browser).
export default function TiersHydrator({ tiers }: { tiers: Tier[] }) {
  setTiers(tiers);
  return null;
}
