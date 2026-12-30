import { refreshTiers } from "@/lib/tiersGuard";
import { isKnownTierId } from "@/lib/config";
import { createFailure } from "@/lib/bookingApi";
import { draftFromInput } from "@/lib/domain/booking";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { BLOCKER_MESSAGES, daypassDraft, packageBlocker, parseDaypassBooking } from "@/lib/daypass";
import { getDaypassStore, getPaymentStore, getStore } from "@/lib/storage";
import { businessNow, isValidISODate } from "@/lib/time";
import { parseBooking } from "@/lib/validate";
import { STATUSES } from "@/lib/config";
import type { Status } from "@/lib/config";

export const dynamic = "force-dynamic";

// Full reservation data (names, phones). Staff only.
export async function GET(req: Request) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  const g = guard(req);
  if (g.res) return g.res;
  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date") ?? undefined;
  const tier = searchParams.get("tier") ?? undefined;
  const status = searchParams.get("status") ?? undefined;
  if (date !== undefined && !isValidISODate(date)) return jsonError(400, "VALIDATION", "تاریخ نامعتبر است.");
  if (tier !== undefined && !isKnownTierId(tier)) return jsonError(400, "VALIDATION", "نوع سیستم یا کنسول نامعتبر است.");
  if (status !== undefined && !STATUSES.some((s) => s.id === status)) return jsonError(400, "VALIDATION", "وضعیت نامعتبر است.");
  try {
    const reservations = await getStore().list({ date, tier, status });
    return json({ reservations, role: g.session.role, today: businessNow().date });
  } catch (e) {
    return storageFailure(e);
  }
}

// Add a reservation for a customer who phoned or walked in.
export async function POST(req: Request) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  const g = guard(req);
  if (g.res) return g.res;
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  // A daypass taken by phone / at the desk: { kind: "daypass", packageId, date, name, phone?, note?, paid? }.
  // paid (default true) = the money was received: the booking is confirmed at once and the payment recorded;
  // paid: false = it waits ("awaiting_payment", devices held) until staff record the payment.
  if (body.value.kind === "daypass") return createDaypass(body.value, g.session.user);

  const parsed = parseBooking(body.value, { staff: true });
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });

  // Staff may register a customer who is already here; cancelled/other states are not valid on creation.
  const requested = body.value.status as Status | undefined;
  const status: Status = requested === "checked_in" ? "checked_in" : "confirmed";
  const draft = draftFromInput(parsed.value, { source: "phone", status, createdBy: g.session.user });

  try {
    const result = await getStore().create(draft); // staff bookings skip the per-phone limit
    if (!result.ok) return createFailure(result, true, draft.tier);
    return json({ reservation: result.reservation }, 201);
  } catch (e) {
    return storageFailure(e);
  }
}

async function createDaypass(data: Record<string, unknown>, user: string): Promise<Response> {
  const parsed = parseDaypassBooking(data, { staff: true });
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  try {
    const pkg = await getDaypassStore().get(parsed.value.packageId);
    if (!pkg || !pkg.active) return jsonError(404, "NOT_FOUND", "این پکیج وجود ندارد یا فعال نیست.");
    const blocker = packageBlocker(pkg, parsed.value.date, businessNow(), true);
    if (blocker) return jsonError(409, blocker, BLOCKER_MESSAGES[blocker]);

    const paid = data.paid !== false;
    const draft = daypassDraft(pkg, parsed.value, {
      source: "phone",
      status: paid ? "confirmed" : "awaiting_payment",
      createdBy: user,
      paymentStatus: paid ? "paid" : "pending",
    });
    const result = await getStore().create(draft); // staff bookings skip the per-phone limit
    if (!result.ok) return createFailure(result, true, draft.tier);
    if (paid) {
      const payments = getPaymentStore();
      const p = await payments.create({ reservationId: result.reservation.id, provider: "admin", amount: draft.total });
      await payments.markPaid(p.id, "");
    }
    return json({ reservation: result.reservation }, 201);
  } catch (e) {
    return storageFailure(e);
  }
}
