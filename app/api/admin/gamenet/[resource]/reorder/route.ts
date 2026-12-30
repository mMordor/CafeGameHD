import { RESOURCES, isResourceName } from "@/lib/gamenet/resources";
import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { getContentStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";

export const dynamic = "force-dynamic";

// Body: { ids: [...] } — ALL ids of the block, in the new display order. Only for blocks with a
// manual order (slides, games, videos); news and events are ordered by their dates.
export async function PUT(req: Request, { params }: { params: { resource: string } }) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  if (!isResourceName(params.resource)) return jsonError(404, "NOT_FOUND", "بخش موردنظر پیدا نشد.");
  if (!RESOURCES[params.resource].manualOrder) return jsonError(400, "VALIDATION", "ترتیب این بخش دستی نیست.");
  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) return body.res;

  const ids = body.value.ids;
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every(isUuid) || new Set(ids).size !== ids.length) {
    return jsonError(400, "VALIDATION", "فهرست شناسه‌ها نامعتبر است.");
  }
  try {
    const store = getContentStore();
    if (!(await store.reorder(params.resource, ids))) {
      return jsonError(409, "LIST_CHANGED", "فهرست تغییر کرده است. صفحه را تازه کنید و دوباره تلاش کنید.");
    }
    await revalidateGamenet();
    return json({ ok: true, items: await store.list(params.resource) });
  } catch (e) {
    return storageFailure(e, "محتوا");
  }
}
