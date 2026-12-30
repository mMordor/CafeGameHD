import { parseResource } from "@/lib/gamenet/parse";
import { RESOURCES, isResourceName } from "@/lib/gamenet/resources";
import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { getContentStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

type Ctx = { params: { resource: string } };

// Content management is admin-only (managers handle reservations). To let managers edit content
// too, drop `{ admin: true }` from the guard() calls in the app/api/admin/gamenet routes.

// All items of one block, including hidden (is_active = false) ones, in display order.
export async function GET(req: Request, { params }: Ctx) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  if (!isResourceName(params.resource)) return jsonError(404, "NOT_FOUND", "بخش موردنظر پیدا نشد.");
  try {
    const items = await getContentStore().list(params.resource);
    return json({ resource: params.resource, manualOrder: RESOURCES[params.resource].manualOrder, items });
  } catch (e) {
    return storageFailure(e, "محتوا");
  }
}

export async function POST(req: Request, { params }: Ctx) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  if (!isResourceName(params.resource)) return jsonError(404, "NOT_FOUND", "بخش موردنظر پیدا نشد.");
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  const parsed = parseResource(RESOURCES[params.resource], body.value, "create");
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  try {
    const item = await getContentStore().create(params.resource, parsed.columns);
    await revalidateGamenet();
    return json({ item }, 201);
  } catch (e) {
    return storageFailure(e, "محتوا");
  }
}
