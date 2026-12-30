// Child process used by concurrency.test.ts: tries to book the SAME slot (all 4 standard seats)
// through the PostgreSQL store, exactly like the parent process would.
import "./testTiers"; // the "standard" fixture tier used below (this runs in its own process)
import { getStore } from "../../lib/storage";
import { draftFromInput } from "../../lib/domain/booking";

const tag = process.argv[2] ?? "0";
const draft = draftFromInput(
  { tier: "standard", seatCount: 4, date: "2099-01-01", startHour: 18, hours: 2, name: `Child ${tag}`, phone: `0912000000${tag}`, note: "" },
  { source: "online", status: "confirmed" }
);
try {
  const r = await getStore().create(draft);
  process.stdout.write(JSON.stringify({ tag, ok: r.ok, code: r.ok ? null : r.code }));
} catch {
  process.stdout.write(JSON.stringify({ tag, ok: false, code: "ERROR" }));
}
process.exit(0);
