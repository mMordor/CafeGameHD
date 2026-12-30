// Usage: npm run seed:gamenet
// Fills EMPTY gamenet content blocks with the starter items from lib/gamenet/seedData.ts so the
// /gamenet page is not blank after the first deploy. A block that already has items (even hidden
// ones) is left untouched, so it is safe to run repeatedly. Every item goes through the same
// validation as items typed in the dashboard.
import { parseResource } from "../lib/gamenet/parse";
import { RESOURCE_NAMES, RESOURCES } from "../lib/gamenet/resources";
import { seedData } from "../lib/gamenet/seedData";
import { resetPool } from "../lib/storage/pool";
import { getContentStore } from "../lib/storage";
import { describeError } from "./describeError";

try {
  const store = getContentStore();
  const data = seedData();
  for (const name of RESOURCE_NAMES) {
    const existing = await store.list(name);
    if (existing.length > 0) {
      console.log(`${name}: already has ${existing.length} item(s), skipped.`);
      continue;
    }
    for (const item of data[name]) {
      const parsed = parseResource(RESOURCES[name], item, "create");
      if (!parsed.ok) throw new Error(`seed ${name}: ${parsed.field}: ${parsed.error}`);
      await store.create(name, parsed.columns);
    }
    console.log(`${name}: inserted ${data[name].length} starter item(s).`);
  }
  console.log("Done.");
} catch (e) {
  console.error(`Seeding failed: ${describeError(e)}`);
  process.exitCode = 1;
} finally {
  resetPool();
}
