import { refreshTiers } from "@/lib/tiersGuard";
import { SITE, getTier, isTierId } from "@/lib/config";
import { createFailure, publicReservation } from "@/lib/bookingApi";
import { dailyOccupancy } from "@/lib/domain/reservation";
import type { Reservation } from "@/lib/domain/reservation";
import { draftFromInput, priceMismatch } from "@/lib/domain/booking";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { once, validKey } from "@/lib/idempotency";
import { normalizePhone } from "@/lib/phone";
import { hit } from "@/lib/rateLimit";
import { clientIp, sameOrigin } from "@/lib/requestInfo";
import { getSmsClient } from "@/lib/sms";
import { getStore } from "@/lib/storage";
import { isValidISODate } from "@/lib/time";
import { parseBooking } from "@/lib/validate";
import { expirePending, issueOtp } from "@/lib/verifyFlow";

export const dynamic = "force-dynamic";

// Public availability: per-hour occupancy + capacity only — never names or phone numbers.
export async function GET(req: Request) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date") ?? "";
  const tier = searchParams.get("tier") ?? "";
  if (!isValidISODate(date) || !isTierId(tier)) return jsonError(400, "VALIDATION", "تاریخ یا نوع سیستم/کنسول نامعتبر است.");
  try {
    const list = await getStore().listBlocking(date, tier);
    const occupancy = dailyOccupancy(list, date, tier, SITE.openHour, SITE.closeHour);
    return json({ capacity: getTier(tier).seats, occupancy });
  } catch (e) {
    return storageFailure(e);
  }
}

// Step 1 of the online flow: creates a PENDING reservation (capacity + serial held until the
// verification deadline) and texts a code to the customer's mobile. There is no payment.
// The reservation becomes "confirmed" in POST /api/reservations/verify, or expires.
export async function POST(req: Request) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");

  // Anti-abuse: per-IP limit only when a trusted proxy is declared (TRUST_PROXY), plus a global flood guard.
  const ip = clientIp(req);
  const windowMs = 10 * 60 * 1000;
  const limits = [hit("book:global", 60, windowMs), ...(ip ? [hit(`book:ip:${ip}`, 6, windowMs)] : [])];
  const blocked = limits.find((l) => !l.ok);
  if (blocked) {
    return json(
      { error: "تعداد درخواست‌ها زیاد است. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED" },
      429,
      { "Retry-After": String(blocked.retryAfterSec) }
    );
  }

  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  const data = body.value;

  // Honeypot: real users never fill this hidden field.
  if (typeof data.website === "string" && data.website.trim() !== "") {
    return jsonError(400, "VALIDATION", "درخواست نامعتبر است.");
  }

  const parsed = parseBooking(data, { staff: false });
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });

  // The SMS code goes to an Iranian mobile; store it in the canonical 09xxxxxxxxx shape so the
  // verify step can find the reservation by (serial, phone).
  const phone = normalizePhone(parsed.value.phone);
  if (!phone) return jsonError(400, "VALIDATION", "شماره موبایل معتبر وارد کنید (مثل ۰۹۱۲۳۴۵۶۷۸۹).", { field: "phone" });
  const draft = draftFromInput({ ...parsed.value, phone }, { source: "online", status: "pending" });

  // The browser may send the total it displayed; if it is stale the customer must see the real price first.
  if (priceMismatch(data.expectedTotal, draft.total)) {
    return jsonError(409, "PRICE_CHANGED", "مبلغ تغییر کرده است. لطفاً مبلغ جدید را بررسی و دوباره تأیید کنید.", { total: draft.total });
  }

  if (!getSmsClient()) {
    return jsonError(503, "SMS_UNAVAILABLE", "سرویس پیامک موقتاً در دسترس نیست. لطفاً بعداً تلاش کنید.");
  }

  const key = req.headers.get("idempotency-key");
  const run = async () => {
    try {
      // Every submit sends one SMS: cap it per phone (shared with the resend route).
      const smsLimit = hit(`otp:phone:${phone}`, 5, windowMs);
      if (!smsLimit.ok) {
        return {
          status: 429,
          body: { error: "تعداد درخواست کد زیاد است. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED", retryAfterSec: smsLimit.retryAfterSec },
        };
      }

      const result = await getStore().create(draft, { maxActivePerPhone: SITE.maxActiveBookingsPerPhone });

      let reservation: Reservation;
      let status = 201;
      if (!result.ok && result.code === "DUPLICATE" && result.reservation?.status === "pending") {
        // Same booking still waiting for its code: send a fresh code for it instead of a dead end.
        reservation = result.reservation;
        status = 200;
      } else if (!result.ok) {
        const res = createFailure(result, false, draft.tier);
        return { status: res.status, body: await res.json() };
      } else {
        reservation = result.reservation;
      }

      const sent = await issueOtp(phone);
      if (!sent.ok) {
        if (status === 201) await expirePending(reservation.id); // nothing to verify: release the hold
        return { status: 503, body: { error: "ارسال پیامک انجام نشد. لطفاً دوباره تلاش کنید.", code: "SMS_UNAVAILABLE" } };
      }

      return { status, body: { reservation: publicReservation(reservation), otp: { expiresInSec: sent.expiresInSec } } };
    } catch (e) {
      const res = storageFailure(e);
      return { status: res.status, body: await res.json() };
    }
  };

  const out = validKey(key) ? await once(key, run) : await run();
  return json(out.body, out.status);
}
