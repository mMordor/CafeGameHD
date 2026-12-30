import { SITE, getTier } from "@/lib/config";
import { createFailure, publicReservation } from "@/lib/bookingApi";
import { BLOCKER_MESSAGES, daypassDraft, packageBlocker, packageHours, parseDaypassBooking } from "@/lib/daypass";
import { packageAvailability } from "@/lib/daypassAvailability";
import { priceMismatch } from "@/lib/domain/booking";
import type { Reservation } from "@/lib/domain/reservation";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { once, validKey } from "@/lib/idempotency";
import { rateLimitedBody } from "@/lib/rateLimitedBody";
import { hit } from "@/lib/rateLimit";
import { clientIp, sameOrigin } from "@/lib/requestInfo";
import { getSmsClient } from "@/lib/sms";
import { getDaypassStore, getStore } from "@/lib/storage";
import { businessNow, isValidISODate } from "@/lib/time";
import { refreshTiers } from "@/lib/tiersGuard";
import { expirePending, issueOtp } from "@/lib/verifyFlow";

export const dynamic = "force-dynamic";

// Public: the active packages and, for the chosen date, whether each one is free (checked on every tier it holds).
// Never exposes who booked what.   GET /api/daypass?date=YYYY-MM-DD   (default: today)
export async function GET(req: Request) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  // ?staff=1 (needs a staff session): the dashboard's phone-booking form. A started window is still offered for
  // today and the booking window is the staff one.
  const staff = new URL(req.url).searchParams.get("staff") === "1";
  if (staff) {
    const g = guard(req);
    if (g.res) return g.res;
  }
  const dateParam = new URL(req.url).searchParams.get("date");
  const date = dateParam ?? businessNow().date;
  if (!isValidISODate(date)) return jsonError(400, "VALIDATION", "تاریخ نامعتبر است.");
  try {
    const packages = (await getDaypassStore().list({ activeOnly: true })).filter((p) => p.tierIds.every((t) => safeTier(t)));
    const rows = await packageAvailability(date, packages, staff);
    return json({
      date,
      packages: rows.map(({ pkg, available, reason }) => ({
        id: pkg.id,
        name: pkg.name,
        startHour: pkg.startHour,
        endHour: pkg.endHour,
        hours: packageHours(pkg),
        price: pkg.price,
        tiers: pkg.tierIds.map((id) => ({ id, nameFa: getTier(id).nameFa })),
        available,
        reason: reason ?? null,
        message: reason ? BLOCKER_MESSAGES[reason] : null,
      })),
    });
  } catch (e) {
    return storageFailure(e);
  }
}

const safeTier = (id: string): boolean => {
  try {
    return getTier(id).active;
  } catch {
    return false;
  }
};

// Step 1 of buying a daypass online: creates a PENDING booking that holds one device of EACH tier of the package for
// its window, and texts a code to the customer's mobile. After the code is verified (POST /api/reservations/verify)
// the booking waits for the payment (POST /api/payments/start); it is confirmed when the payment succeeds, or it
// expires and frees the devices. Body: { packageId, date, name, phone, note?, expectedTotal? }.
export async function POST(req: Request) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");

  const ip = clientIp(req);
  const windowMs = 10 * 60 * 1000;
  const limits = [hit("book:global", 60, windowMs), ...(ip ? [hit(`book:ip:${ip}`, 6, windowMs)] : [])];
  const blocked = limits.find((l) => !l.ok);
  if (blocked) return rateLimitedBody(blocked.retryAfterSec);

  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  const data = body.value;
  if (typeof data.website === "string" && data.website.trim() !== "") return jsonError(400, "VALIDATION", "درخواست نامعتبر است.");

  const parsed = parseDaypassBooking(data, { staff: false });
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  const input = parsed.value;

  let draft;
  try {
    const pkg = await getDaypassStore().get(input.packageId);
    if (!pkg || !pkg.active) return jsonError(404, "NOT_FOUND", "این پکیج وجود ندارد یا فعال نیست.");
    const blocker = packageBlocker(pkg, input.date, businessNow());
    if (blocker) return jsonError(409, blocker, BLOCKER_MESSAGES[blocker]);
    draft = daypassDraft(pkg, input, { source: "online", status: "pending", paymentStatus: "none" });
  } catch (e) {
    return storageFailure(e);
  }

  // The price is the package's fixed price. If the browser showed a different one, the customer must see the new one first.
  if (priceMismatch(data.expectedTotal, draft.total)) {
    return jsonError(409, "PRICE_CHANGED", "مبلغ تغییر کرده است. لطفاً مبلغ جدید را بررسی و دوباره تأیید کنید.", { total: draft.total });
  }
  if (!getSmsClient()) return jsonError(503, "SMS_UNAVAILABLE", "سرویس پیامک موقتاً در دسترس نیست. لطفاً بعداً تلاش کنید.");

  const run = async () => {
    try {
      const smsLimit = hit(`otp:phone:${input.phone}`, 5, windowMs);
      if (!smsLimit.ok) {
        return { status: 429, body: { error: "تعداد درخواست کد زیاد است. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED", retryAfterSec: smsLimit.retryAfterSec } };
      }
      const result = await getStore().create(draft, { maxActivePerPhone: SITE.maxActiveBookingsPerPhone });

      let reservation: Reservation;
      let status = 201;
      if (!result.ok && result.code === "DUPLICATE" && result.reservation?.status === "pending") {
        reservation = result.reservation; // same booking still waiting for its code: send a fresh one
        status = 200;
      } else if (!result.ok) {
        const res = createFailure(result, false, draft.tier);
        return { status: res.status, body: await res.json() };
      } else {
        reservation = result.reservation;
      }

      const sent = await issueOtp(input.phone, "رزرو daypass");
      if (!sent.ok) {
        if (status === 201) await expirePending(reservation.id);
        return { status: 503, body: { error: "ارسال پیامک انجام نشد. لطفاً دوباره تلاش کنید.", code: "SMS_UNAVAILABLE" } };
      }
      return { status, body: { reservation: publicReservation(reservation), otp: { expiresInSec: sent.expiresInSec } } };
    } catch (e) {
      const res = storageFailure(e);
      return { status: res.status, body: await res.json() };
    }
  };

  const key = req.headers.get("idempotency-key");
  const out = validKey(key) ? await once(key, run) : await run();
  return json(out.body, out.status);
}
