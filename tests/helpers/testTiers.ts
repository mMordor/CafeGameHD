// Test fixtures: besides the default tiers ("pc", "ps5") the booking tests also use two extra PC tiers
// with different capacities and prices ("standard": 4 devices at 130,000; "pro": 6 devices at 140,000), so
// they can check things that need several tiers (separate capacities, moving a booking between tiers...).
// Importing this file registers them in the live tier registry; tests/helpers.ts also seeds them in the
// test database.
import { DEFAULT_TIERS, THEME_PRESETS, setTiers } from "../../lib/config";
import type { Tier } from "../../lib/config";

const pc = DEFAULT_TIERS[0];

export const STANDARD: Tier = {
  ...pc, id: "standard", nameEn: "Standard", nameFa: "استاندارد", pricePerSeatHour: 130000, seats: 4, sortOrder: 10,
};
export const PRO: Tier = {
  ...pc, id: "pro", nameEn: "Pro", nameFa: "پرو", pricePerSeatHour: 140000, seats: 6, sortOrder: 11,
  themePreset: "ice", theme: THEME_PRESETS.ice.theme,
};
export const TEST_TIERS: Tier[] = [...DEFAULT_TIERS, STANDARD, PRO];

setTiers(TEST_TIERS);
