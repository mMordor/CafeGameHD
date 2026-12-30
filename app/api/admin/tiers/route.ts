import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { getTierStore } from "@/lib/storage";
import { invalidateTiers } from "@/lib/storage/tierRegistry";
import { newTierId, parseTierInput } from "@/lib/tiers";
import type { TierInput } from "@/lib/tiers";

export const dynamic = "force-dynamic";

// Tiers = the kinds of bookable devices (PC, PS5, ...), with their price per hour, number of devices
// and specs. Admin only.

// All tiers (inactive ones too) in display order; `inUse` = has reservations (cannot be deleted).
export async function GET(req: Request) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  try {
    const store = getTierStore();
    const [tiers, used] = await Promise.all([store.list(), store.inUseIds()]);
    return json({ tiers: tiers.map((t) => ({ ...t, inUse: used.has(t.id) })) });
  } catch (e) {
    return storageFailure(e, "سیستم‌ها");
  }
}

export async function POST(req: Request) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  const parsed = parseTierInput(body.value, "create");
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  try {
    const store = getTierStore();
    const taken = new Set((await store.list()).map((t) => t.id));
    const id = newTierId(parsed.value.nameEn ?? "", taken);
    const tier = await store.create(id, parsed.value as TierInput);
    invalidateTiers();
    await revalidateGamenet();
    return json({ tier: { ...tier, inUse: false } }, 201);
  } catch (e) {
    return storageFailure(e, "سیستم‌ها");
  }
}
