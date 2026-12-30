import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { normalizePhone } from "@/lib/phone";
import { hit } from "@/lib/rateLimit";
import { clientIp, sameOrigin } from "@/lib/requestInfo";
import { getEventRegistrationStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";
import { issueOtp } from "@/lib/verifyFlow";

export const dynamic = "force-dynamic";

// Sends a NEW code for a registration that is still pending (the previous code stops working).
// Limits: 5 SMS per phone per 10 minutes (shared with the other flows), per-IP when TRUST_PROXY.
export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  const phone = normalizePhone(body.value.phone);
  const registrationId = String(body.value.registrationId ?? "");
  if (!phone || !isUuid(params.id) || !isUuid(registrationId)) return jsonError(400, "VALIDATION", "اطلاعات ثبت‌نام نامعتبر است.");

  const windowMs = 10 * 60 * 1000;
  const ip = clientIp(req);
  const limits = [hit("otp:global", 60, windowMs), ...(ip ? [hit(`otp:ip:${ip}`, 5, windowMs)] : []), hit(`otp:phone:${phone}`, 5, windowMs)];
  const blocked = limits.find((l) => !l.ok);
  if (blocked) {
    return json({ error: "تعداد درخواست کد زیاد است. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED" }, 429, {
      "Retry-After": String(blocked.retryAfterSec),
    });
  }

  try {
    const reg = await getEventRegistrationStore().findPending(params.id, registrationId, phone);
    if (!reg) return jsonError(410, "REGISTRATION_EXPIRED", "مهلت تأیید این ثبت‌نام تمام شده است. لطفاً دوباره ثبت‌نام کنید.");
    const sent = await issueOtp(phone, "ثبت‌نام مسابقه");
    if (!sent.ok) return jsonError(503, "SMS_UNAVAILABLE", "ارسال پیامک انجام نشد. لطفاً دوباره تلاش کنید.");
    return json({ ok: true, expiresInSec: sent.expiresInSec });
  } catch (e) {
    return storageFailure(e, "ثبت‌نام");
  }
}
