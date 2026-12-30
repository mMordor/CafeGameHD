import { refreshTiers } from "@/lib/tiersGuard";
import { OTP } from "@/lib/config";
import { publicReservation } from "@/lib/bookingApi";
import { normalizeDigits } from "@/lib/format";
import { codeMatches } from "@/lib/domain/otp";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { normalizePhone } from "@/lib/phone";
import { hit } from "@/lib/rateLimit";
import { sameOrigin } from "@/lib/requestInfo";
import { notifyManagement } from "@/lib/sms";
import { getOtpStore, getStore } from "@/lib/storage";
import { awaitPayment, confirmPending, expirePending, managementText } from "@/lib/verifyFlow";

export const dynamic = "force-dynamic";

// Step 2 of the online flow. Body: { phone, serial, code }.
//   right code                    → reservation becomes "confirmed", management gets an SMS
//   OTP.maxAttempts wrong codes   → reservation is expired (capacity released)
//   verification deadline passed  → already expired by the sweep (410)
export async function POST(req: Request) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  const phone = normalizePhone(body.value.phone);
  const serial = normalizeDigits(String(body.value.serial ?? "")).trim();
  const code = normalizeDigits(String(body.value.code ?? "")).replace(/\D/g, "");
  if (!phone || !/^\d{4}$/.test(serial)) return jsonError(400, "VALIDATION", "اطلاعات رزرو نامعتبر است.");
  // The provider decides the code length (3–10 digits), so only the shape is checked here.
  if (!/^\d{3,10}$/.test(code)) return jsonError(400, "OTP_INVALID", "کد تأیید معتبر نیست.");

  const blocked = hit(`otp:verify:${phone}`, 10, 10 * 60 * 1000);
  if (!blocked.ok) {
    return json({ error: "تلاش‌های زیاد. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED" }, 429, {
      "Retry-After": String(blocked.retryAfterSec),
    });
  }

  try {
    const store = getStore();
    const otps = getOtpStore();

    const r = await store.findActiveBySerial(serial, phone);
    if (!r) return jsonError(410, "RESERVATION_EXPIRED", "مهلت تأیید این رزرو تمام شده است. لطفاً دوباره رزرو کنید.");
    if (r.status === "awaiting_payment") {
      return jsonError(409, "AWAITING_PAYMENT", "شماره‌ی شما تأیید شده است؛ مرحله‌ی پرداخت باقی مانده است.");
    }
    if (r.status !== "pending") return jsonError(409, "ALREADY_CONFIRMED", "این رزرو قبلاً تأیید شده است.");

    const exhausted = () =>
      jsonError(410, "OTP_EXHAUSTED", "تعداد تلاش‌های ناموفق بیش از حد مجاز بود و رزرو لغو شد. لطفاً دوباره رزرو کنید.");

    const record = await otps.latestActive(phone);
    if (!record || record.expiresAt < new Date().toISOString()) {
      // The reservation is still pending: the customer can ask for a new code until its deadline.
      return jsonError(400, "OTP_EXPIRED", "کد منقضی شده است. کد جدید دریافت کنید.");
    }
    if (record.attempts >= OTP.maxAttempts) {
      await expirePending(r.id);
      return exhausted();
    }

    if (!codeMatches(phone, code, record.codeHash)) {
      const attempts = await otps.bumpAttempts(record.id);
      if (attempts >= OTP.maxAttempts) {
        await expirePending(r.id);
        return exhausted();
      }
      return jsonError(400, "OTP_INVALID", `کد اشتباه است. ${OTP.maxAttempts - attempts} تلاش باقی مانده.`);
    }

    await otps.consume(record.id);

    // A daypass is not confirmed by the code alone: it now waits for the payment (devices stay held for a while).
    if (r.kind === "daypass") {
      const waiting = await awaitPayment(r.id);
      if (!waiting.ok) {
        return jsonError(410, "RESERVATION_EXPIRED", "مهلت تأیید این رزرو تمام شده است. لطفاً دوباره رزرو کنید.");
      }
      return json({ ok: true, payment: { required: true }, reservation: publicReservation(waiting.reservation) });
    }

    const confirmed = await confirmPending(r.id);
    if (!confirmed.ok) {
      return jsonError(410, "RESERVATION_EXPIRED", "مهلت تأیید این رزرو تمام شده است. لطفاً دوباره رزرو کنید.");
    }

    await notifyManagement(managementText(confirmed.reservation));
    return json({ ok: true, reservation: publicReservation(confirmed.reservation) });
  } catch (e) {
    return storageFailure(e);
  }
}
