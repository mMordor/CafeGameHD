import { checkMerged, parseResource } from "@/lib/gamenet/parse";
import { RESOURCES, isResourceName } from "@/lib/gamenet/resources";
import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { getContentStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

type Ctx = { params: { resource: string; id: string } };

const NOT_FOUND = () => jsonError(404, "NOT_FOUND", "مورد پیدا نشد.");

export async function GET(req: Request, { params }: Ctx) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  if (!isResourceName(params.resource)) return NOT_FOUND();
  try {
    const item = await getContentStore().get(params.resource, params.id);
    return item ? json({ item }) : NOT_FOUND();
  } catch (e) {
    return storageFailure(e, "محتوا");
  }
}

// Partial update: send only the fields that change (e.g. { isActive: false } to hide an item).
export async function PATCH(req: Request, { params }: Ctx) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  if (!isResourceName(params.resource)) return NOT_FOUND();
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  const def = RESOURCES[params.resource];
  const parsed = parseResource(def, body.value, "update");
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  if (Object.keys(parsed.columns).length === 0) return jsonError(400, "VALIDATION", "چیزی برای به‌روزرسانی ارسال نشده است.");

  try {
    const store = getContentStore();
    const current = await store.get(params.resource, params.id);
    if (!current) return NOT_FOUND();
    const bad = checkMerged(def, { ...current, ...parsed.record });
    if (bad) return jsonError(400, "VALIDATION", bad.error, { field: bad.field });
    const item = await store.update(params.resource, params.id, parsed.columns);
    if (!item) return NOT_FOUND();
    await revalidateGamenet();
    return json({ item });
  } catch (e) {
    return storageFailure(e, "محتوا");
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  if (!isResourceName(params.resource)) return NOT_FOUND();
  try {
    const ok = await getContentStore().remove(params.resource, params.id);
    if (!ok) return NOT_FOUND();
    await revalidateGamenet();
    return json({ ok: true });
  } catch (e) {
    return storageFailure(e, "محتوا");
  }
}
