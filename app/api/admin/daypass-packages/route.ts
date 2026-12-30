import { checkWindow, parsePackageInput } from "@/lib/daypass";
import type { PackageInput } from "@/lib/daypass";
import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { getDaypassStore } from "@/lib/storage";
import { refreshTiers } from "@/lib/tiersGuard";

export const dynamic = "force-dynamic";

// Daypass packages (admin only): name, hours window, tiers it holds a device of, ONE fixed price.
export async function GET(req: Request) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  try {
    return json({ packages: await getDaypassStore().list() });
  } catch (e) {
    return storageFailure(e, "daypass");
  }
}

export async function POST(req: Request) {
  const tiersDown = await refreshTiers(); // the tiers it includes are checked against the live ones
  if (tiersDown) return tiersDown;
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  const parsed = parsePackageInput(body.value, "create");
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  const input = parsed.value as PackageInput;
  const bad = checkWindow(input);
  if (bad) return jsonError(400, "VALIDATION", bad.error, { field: bad.field });
  try {
    const pkg = await getDaypassStore().create(input);
    await revalidateGamenet();
    return json({ package: pkg }, 201);
  } catch (e) {
    return storageFailure(e, "daypass");
  }
}
