import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { getTierStore } from "@/lib/storage";
import { invalidateTiers } from "@/lib/storage/tierRegistry";
import { parseTierInput } from "@/lib/tiers";

export const dynamic = "force-dynamic";

const NOT_FOUND = () => jsonError(404, "NOT_FOUND", "این نوع دستگاه پیدا نشد.");
const LAST_ACTIVE = () => jsonError(409, "LAST_ACTIVE", "حداقل یک نوع دستگاه باید فعال بماند تا مشتری بتواند رزرو کند.");

// Partial update, e.g. { pricePerSeatHour: 150000 } or { active: false }. Changing the price only affects
// FUTURE bookings: existing reservations keep the unit price they were booked at.
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  const parsed = parseTierInput(body.value, "update");
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  if (Object.keys(parsed.value).length === 0) return jsonError(400, "VALIDATION", "چیزی برای به‌روزرسانی ارسال نشده است.");
  try {
    const store = getTierStore();
    const all = await store.list();
    const current = all.find((t) => t.id === params.id);
    if (!current) return NOT_FOUND();
    if (parsed.value.active === false && current.active && all.filter((t) => t.active).length <= 1) return LAST_ACTIVE();
    const tier = await store.update(params.id, parsed.value);
    if (!tier) return NOT_FOUND();
    invalidateTiers();
    await revalidateGamenet();
    return json({ tier });
  } catch (e) {
    return storageFailure(e, "سیستم‌ها");
  }
}

// Only a tier that has never been booked can be deleted; otherwise deactivate it (it then disappears from
// the booking page while old reservations keep showing it).
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  try {
    const store = getTierStore();
    const all = await store.list();
    const current = all.find((t) => t.id === params.id);
    if (!current) return NOT_FOUND();
    if (current.active && all.filter((t) => t.active).length <= 1) return LAST_ACTIVE();
    const r = await store.remove(params.id);
    if (!r.ok) {
      return r.reason === "IN_USE"
        ? jsonError(409, "IN_USE", "برای این نوع دستگاه رزرو ثبت شده است و حذف نمی‌شود؛ آن را غیرفعال کنید.")
        : NOT_FOUND();
    }
    invalidateTiers();
    await revalidateGamenet();
    return json({ ok: true });
  } catch (e) {
    return storageFailure(e, "سیستم‌ها");
  }
}
