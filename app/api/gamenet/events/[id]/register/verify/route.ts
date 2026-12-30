import { normalizeDigits } from "@/lib/format";
import { checkOtp } from "@/lib/gamenet/otpCheck";
import { revalidateGamenet } from "@/lib/gamenet/revalidate";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { normalizePhone } from "@/lib/phone";
import { hit } from "@/lib/rateLimit";
import { sameOrigin } from "@/lib/requestInfo";
import { notifyManagement } from "@/lib/sms";
import { getContentStore, getEventRegistrationStore, getOtpStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";

export const dynamic = "force-dynamic";

// Step 2. Body: { phone, registrationId, code }.
//   right code                   → confirmed, management gets an SMS
//   OTP.maxAttempts wrong codes  → registration expired (place released)
//   verification deadline passed → 410
export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  const phone = normalizePhone(body.value.phone);
  const registrationId = String(body.value.registrationId ?? "");
  const code = normalizeDigits(String(body.value.code ?? "")).replace(/\D/g, "");
  if (!phone || !isUuid(params.id) || !isUuid(registrationId)) return jsonError(400, "VALIDATION", "اطلاعات ثبت‌نام نامعتبر است.");
  if (!/^\d{3,10}$/.test(code)) return jsonError(400, "OTP_INVALID", "کد تأیید معتبر نیست.");

  const limited = hit(`otp:verify:${phone}`, 10, 10 * 60 * 1000);
  if (!limited.ok) {
    return json({ error: "تلاش‌های زیاد. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED" }, 429, {
      "Retry-After": String(limited.retryAfterSec),
    });
  }

  try {
    const store = getEventRegistrationStore();
    const reg = await store.findPending(params.id, registrationId, phone);
    if (!reg) return jsonError(410, "REGISTRATION_EXPIRED", "مهلت تأیید این ثبت‌نام تمام شده است. لطفاً دوباره ثبت‌نام کنید.");

    const check = await checkOtp(phone, code);
    if (!check.ok) {
      if (check.exhausted) await store.expire(reg.id);
      return jsonError(check.status, check.code, check.message);
    }

    await getOtpStore().consume(check.recordId);
    const confirmed = await store.confirm(params.id, registrationId, phone);
    if (!confirmed) return jsonError(410, "REGISTRATION_EXPIRED", "مهلت تأیید این ثبت‌نام تمام شده است. لطفاً دوباره ثبت‌نام کنید.");

    await revalidateGamenet();
    // Tell the venue staff (best effort: a failed SMS never undoes a verified registration).
    const event = await getContentStore().get("events", params.id).catch(() => null);
    const lines = [
      `ثبت‌نام جدید در رویداد «${event ? String(event.title) : "؟"}»`,
      `${confirmed.name} - ${confirmed.phone}`,
      ...(confirmed.teamName ? [`تیم: ${confirmed.teamName}`] : []),
    ];
    await notifyManagement(lines.join("\n"));

    return json({ ok: true, registration: { id: confirmed.id, status: "confirmed" } });
  } catch (e) {
    return storageFailure(e, "ثبت‌نام");
  }
}
