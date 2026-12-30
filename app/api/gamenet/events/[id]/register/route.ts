import { VERIFY } from "@/lib/config";
import { REGISTRATION_ERRORS, parseRegistrationInput } from "@/lib/gamenet/registration";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { hit } from "@/lib/rateLimit";
import { clientIp, sameOrigin } from "@/lib/requestInfo";
import { getSmsClient } from "@/lib/sms";
import { getEventRegistrationStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";
import { issueOtp } from "@/lib/verifyFlow";

export const dynamic = "force-dynamic";

// Step 1 of registering for an event (tournament). Body: { name, phone, teamName? }.
// Creates a PENDING registration (it holds a place for VERIFY.holdMinutes) and texts a code to the
// visitor's mobile. It becomes "confirmed" in POST .../register/verify. No payment is involved.
export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");
  if (!isUuid(params.id)) return jsonError(404, "NOT_FOUND", REGISTRATION_ERRORS.NOT_FOUND.message);

  // Anti-abuse: per-IP limit only with a trusted proxy (TRUST_PROXY) + a global flood guard.
  const ip = clientIp(req);
  const windowMs = 10 * 60 * 1000;
  const limits = [hit("evreg:global", 60, windowMs), ...(ip ? [hit(`evreg:ip:${ip}`, 6, windowMs)] : [])];
  const blocked = limits.find((l) => !l.ok);
  if (blocked) {
    return json({ error: "تعداد درخواست‌ها زیاد است. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED" }, 429, {
      "Retry-After": String(blocked.retryAfterSec),
    });
  }

  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  // Honeypot: real visitors never fill this hidden field.
  if (typeof body.value.website === "string" && body.value.website.trim() !== "") {
    return jsonError(400, "VALIDATION", "درخواست نامعتبر است.");
  }
  const parsed = parseRegistrationInput(body.value);
  if (!parsed.ok) return jsonError(400, "VALIDATION", parsed.error, { field: parsed.field });
  const { phone } = parsed.value;

  if (!getSmsClient()) return jsonError(503, "SMS_UNAVAILABLE", "سرویس پیامک موقتاً در دسترس نیست. لطفاً بعداً تلاش کنید.");

  // Every submit sends one SMS: cap it per phone (shared with the reservation flow).
  const smsLimit = hit(`otp:phone:${phone}`, 5, windowMs);
  if (!smsLimit.ok) {
    return json({ error: "تعداد درخواست کد زیاد است. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED" }, 429, {
      "Retry-After": String(smsLimit.retryAfterSec),
    });
  }

  try {
    const store = getEventRegistrationStore();
    const result = await store.create({ eventId: params.id, ...parsed.value, holdMinutes: VERIFY.holdMinutes });
    if (!result.ok) {
      const e = REGISTRATION_ERRORS[result.code];
      return jsonError(e.status, result.code, e.message);
    }
    const sent = await issueOtp(phone, "ثبت‌نام مسابقه");
    if (!sent.ok) {
      if (!result.renewed) await store.expire(result.registration.id); // nothing to verify: release the place
      return jsonError(503, "SMS_UNAVAILABLE", "ارسال پیامک انجام نشد. لطفاً دوباره تلاش کنید.");
    }
    return json(
      { registration: { id: result.registration.id, status: "pending" }, otp: { expiresInSec: sent.expiresInSec } },
      result.renewed ? 200 : 201
    );
  } catch (e) {
    return storageFailure(e, "ثبت‌نام");
  }
}
