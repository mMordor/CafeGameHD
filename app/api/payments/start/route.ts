import { holdMinutes } from "@/lib/payments/config";
import { startPayment } from "@/lib/payments/service";
import { normalizeDigits } from "@/lib/format";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { normalizePhone } from "@/lib/phone";
import { hit } from "@/lib/rateLimit";
import { sameOrigin } from "@/lib/requestInfo";
import { getStore } from "@/lib/storage";
import { refreshTiers } from "@/lib/tiersGuard";
import { rateLimitedBody } from "@/lib/rateLimitedBody";

export const dynamic = "force-dynamic";

// Step 3 of buying a daypass (after the SMS code): asks the gateway for a payment and returns where to send the
// customer. Body: { phone, serial } (the booking is found the same way as in the verify step).
//   { redirectUrl }            -> send the browser there (the gateway page)
//   { manual: { instructions } }-> no gateway: show the instructions; staff confirm the payment in the dashboard
export async function POST(req: Request) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  const phone = normalizePhone(body.value.phone);
  const serial = normalizeDigits(String(body.value.serial ?? "")).trim();
  if (!phone || !/^\d{4}$/.test(serial)) return jsonError(400, "VALIDATION", "اطلاعات رزرو نامعتبر است.");
  const limited = hit(`pay:start:${phone}`, 10, 10 * 60 * 1000);
  if (!limited.ok) return rateLimitedBody(limited.retryAfterSec);

  try {
    const r = await getStore().findActiveBySerial(serial, phone);
    if (!r || r.kind !== "daypass") return jsonError(410, "RESERVATION_EXPIRED", "مهلت پرداخت این رزرو تمام شده است. لطفاً دوباره رزرو کنید.");
    if (r.status !== "awaiting_payment") {
      return r.status === "pending"
        ? jsonError(409, "NOT_VERIFIED", "ابتدا کد تأیید پیامکی را وارد کنید.")
        : jsonError(409, "ALREADY_PAID", "این رزرو قبلاً تأیید شده است.");
    }
    const started = await startPayment(r, req);
    if (!started.ok) {
      return started.code === "GATEWAY_UNAVAILABLE"
        ? jsonError(503, "GATEWAY_UNAVAILABLE", "درگاه پرداخت پیکربندی نشده است. با مجموعه تماس بگیرید.")
        : jsonError(502, "GATEWAY_ERROR", "اتصال به درگاه پرداخت برقرار نشد. کمی بعد دوباره تلاش کنید.");
    }
    return json({
      paymentId: started.payment.id,
      amount: r.total,
      payBy: r.paymentExpiresAt,
      holdMinutes: holdMinutes(),
      redirectUrl: started.redirectUrl ?? null,
      manual: started.manual ?? null,
    });
  } catch (e) {
    return storageFailure(e, "پرداخت");
  }
}
