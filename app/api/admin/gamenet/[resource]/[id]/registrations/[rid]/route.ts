import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { getEventRegistrationStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

// Admin: cancel a registration (pending or confirmed) — its place becomes free again.
// Body: { status: "cancelled" } (the only change supported).
export async function PATCH(req: Request, { params }: { params: { resource: string; id: string; rid: string } }) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  if (params.resource !== "events") return jsonError(404, "NOT_FOUND", "رویداد پیدا نشد.");
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  if (body.value.status !== "cancelled") return jsonError(400, "VALIDATION", "فقط لغو ثبت‌نام (status: cancelled) پشتیبانی می‌شود.");
  try {
    const reg = await getEventRegistrationStore().cancel(params.id, params.rid);
    if (!reg) return jsonError(404, "NOT_FOUND", "ثبت‌نام فعالی با این شناسه پیدا نشد.");
    await revalidateGamenet();
    return json({ registration: reg });
  } catch (e) {
    return storageFailure(e, "ثبت‌نام");
  }
}
