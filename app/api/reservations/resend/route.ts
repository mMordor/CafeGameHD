import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { normalizeDigits } from "@/lib/format";
import { normalizePhone } from "@/lib/phone";
import { hit } from "@/lib/rateLimit";
import { clientIp, sameOrigin } from "@/lib/requestInfo";
import { getStore } from "@/lib/storage";
import { issueOtp } from "@/lib/verifyFlow";

export const dynamic = "force-dynamic";

// Sends a NEW code for a reservation that is still pending (the previous code stops working).
// Limits: 5 SMS per phone per 10 minutes (shared with the create route), per-IP when TRUST_PROXY.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  const phone = normalizePhone(body.value.phone);
  const serial = normalizeDigits(String(body.value.serial ?? "")).trim();
  if (!phone || !/^\d{4}$/.test(serial)) return jsonError(400, "VALIDATION", "اطلاعات رزرو نامعتبر است.");

  const windowMs = 10 * 60 * 1000;
  const ip = clientIp(req);
  const limits = [hit("otp:global", 60, windowMs), ...(ip ? [hit(`otp:ip:${ip}`, 5, windowMs)] : []), hit(`otp:phone:${phone}`, 5, windowMs)];
  const blocked = limits.find((l) => !l.ok);
  if (blocked) {
    return json(
      { error: "تعداد درخواست کد زیاد است. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED" },
      429,
      { "Retry-After": String(blocked.retryAfterSec) }
    );
  }

  try {
    const r = await getStore().findActiveBySerial(serial, phone);
    if (!r) return jsonError(410, "RESERVATION_EXPIRED", "مهلت تأیید این رزرو تمام شده است. لطفاً دوباره رزرو کنید.");
    if (r.status !== "pending") return jsonError(409, "ALREADY_CONFIRMED", "این رزرو قبلاً تأیید شده است.");
    const sent = await issueOtp(phone);
    if (!sent.ok) return jsonError(503, "SMS_UNAVAILABLE", "ارسال پیامک انجام نشد. لطفاً دوباره تلاش کنید.");
    return json({ ok: true, expiresInSec: sent.expiresInSec });
  } catch (e) {
    return storageFailure(e);
  }
}
