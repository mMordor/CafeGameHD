import { checkWindow, parsePackageInput } from "@/lib/daypass";
import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { getDaypassStore } from "@/lib/storage";
import { refreshTiers } from "@/lib/tiersGuard";

export const dynamic = "force-dynamic";

const NOT_FOUND = () => jsonError(404, "NOT_FOUND", "پکیج پیدا نشد.");

// Partial update, e.g. { price: 600000 } or { active: false }. Bookings already made keep the price, the window
// and the name they were made with.
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  const parsed = parsePackageInput(body.value, "update");
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  if (Object.keys(parsed.value).length === 0) return jsonError(400, "VALIDATION", "چیزی برای به‌روزرسانی ارسال نشده است.");
  try {
    const store = getDaypassStore();
    const current = await store.get(params.id);
    if (!current) return NOT_FOUND();
    const bad = checkWindow({ ...current, ...parsed.value });
    if (bad) return jsonError(400, "VALIDATION", bad.error, { field: bad.field });
    const pkg = await store.update(params.id, parsed.value);
    if (!pkg) return NOT_FOUND();
    await revalidateGamenet();
    return json({ package: pkg });
  } catch (e) {
    return storageFailure(e, "daypass");
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  try {
    if (!(await getDaypassStore().remove(params.id))) return NOT_FOUND();
    await revalidateGamenet();
    return json({ ok: true });
  } catch (e) {
    return storageFailure(e, "daypass");
  }
}
