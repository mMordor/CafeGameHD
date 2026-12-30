// Payment flow of daypass bookings (server only).
//
//   customer: booking created (pending) -> SMS code verified -> awaiting_payment (devices held until the deadline)
//   startPayment()      creates a payment and asks the gateway where to send the customer
//   settleReturn()      the customer is back from the gateway: verify with the gateway, settle the payment ONCE and
//                       confirm the booking
//   fulfilPaidReservation()   awaiting_payment -> confirmed (also used when staff record a payment)
//
// A payment is settled at most once (PaymentStore.markPaid is atomic), so a repeated callback or two browser tabs
// can never confirm or count a booking twice. If a customer pays after the hold expired the booking is revived when
// its devices are still free, otherwise it is flagged "refund_needed" for staff.
import { formatJalaliShort, formatTimeRange, formatToman, toPersianDigits } from "../format";
import type { Reservation } from "../domain/reservation";
import { notifyManagement, getSmsClient } from "../sms";
import { SITE } from "../config";
import { tierNames } from "../daypass";
import { getPaymentStore, getStore } from "../storage";
import { siteBaseUrl } from "./config";
import { activeGateway, gatewayFor } from "./index";
import type { Payment, PaymentProviderId } from "./types";

// ------------------------------------------------------------------------------------------------ starting

export type StartPaymentResult =
  | { ok: true; payment: Payment; redirectUrl?: string; manual?: { instructions: string } }
  | { ok: false; code: "GATEWAY_UNAVAILABLE" | "GATEWAY_ERROR" };

export async function startPayment(r: Reservation, req: Request): Promise<StartPaymentResult> {
  const gateway = activeGateway();
  if (!gateway) return { ok: false, code: "GATEWAY_UNAVAILABLE" };
  const payments = getPaymentStore();

  // A manual payment is just "waiting for the venue to confirm": reuse the open one instead of piling up rows.
  if (gateway.id === "manual") {
    const last = await payments.latestForReservation(r.id);
    const payment = last && last.status === "pending" && last.provider === "manual" ? last : await payments.create({ reservationId: r.id, provider: "manual", amount: r.total });
    const started = await gateway.start({ paymentId: payment.id, amount: r.total, description: "", mobile: r.phone, callbackUrl: "" });
    return started.ok && started.manual ? { ok: true, payment, manual: started.manual } : { ok: false, code: "GATEWAY_ERROR" };
  }

  const payment = await payments.create({ reservationId: r.id, provider: gateway.id, amount: r.total });
  const started = await gateway.start({
    paymentId: payment.id,
    amount: r.total,
    description: `${r.packageName || "Daypass"} - ${SITE.name}`,
    mobile: r.phone,
    callbackUrl: `${siteBaseUrl(req)}/api/payments/callback?pid=${payment.id}`,
  });
  if (!started.ok) {
    console.error(`[payment] ${gateway.id} start failed: ${started.error}`);
    await payments.markFailed(payment.id);
    return { ok: false, code: "GATEWAY_ERROR" };
  }
  await payments.setAuthority(payment.id, started.authority);
  return { ok: true, payment: { ...payment, authority: started.authority }, redirectUrl: started.redirectUrl };
}

// ------------------------------------------------------------------------------------------------ fulfilling

export type FulfilResult =
  | { ok: true; reservation: Reservation; wasAlreadyConfirmed: boolean }
  | { ok: false; code: "NOT_FOUND" | "INVALID_STATE" | "REFUND_NEEDED" };

const CONFIRMED_LIKE = ["confirmed", "checked_in", "completed"];
const REVIVABLE = ["awaiting_payment", "pending", "expired"]; // a payment arriving in these states confirms the booking

// The payment of this booking has been received: confirm it. Safe to call twice.
export async function fulfilPaidReservation(reservationId: string): Promise<FulfilResult> {
  const store = getStore();
  let previous = "";
  const r = await store.update(reservationId, (cur) => {
    previous = cur.status;
    if (cur.kind !== "daypass") return { error: { code: "INVALID_STATE", message: "این رزرو از نوع daypass نیست." } };
    if (CONFIRMED_LIKE.includes(cur.status)) return { patch: { paymentStatus: "paid" } };
    if (REVIVABLE.includes(cur.status)) return { patch: { status: "confirmed", paymentStatus: "paid" } };
    // cancelled / no_show: the customer paid for a booking that no longer exists
    return { patch: { paymentStatus: "refund_needed" } };
  });
  if (!r.ok) {
    if (r.code === "NOT_FOUND") return { ok: false, code: "NOT_FOUND" };
    if (r.code === "CONFLICT" || r.code === "SERIAL_EXHAUSTED") {
      // The hold had expired and the devices were taken meanwhile: the money must go back.
      await store.update(reservationId, () => ({ patch: { paymentStatus: "refund_needed" } }));
      return { ok: false, code: "REFUND_NEEDED" };
    }
    return { ok: false, code: "INVALID_STATE" };
  }
  if (r.reservation.paymentStatus === "refund_needed") return { ok: false, code: "REFUND_NEEDED" };
  const wasAlreadyConfirmed = CONFIRMED_LIKE.includes(previous);
  if (!wasAlreadyConfirmed) await notifyDaypassConfirmed(r.reservation);
  return { ok: true, reservation: r.reservation, wasAlreadyConfirmed };
}

// ------------------------------------------------------------------------------------------------ the customer is back

export type SettleOutcome = "paid" | "already_paid" | "refund_needed" | "cancelled" | "failed" | "not_found";

export async function settleReturn(paymentId: string, query: Record<string, string>): Promise<{ outcome: SettleOutcome; payment: Payment | null }> {
  const payments = getPaymentStore();
  const payment = await payments.get(paymentId);
  if (!payment) return { outcome: "not_found", payment: null };
  if (payment.status === "paid") return { outcome: "already_paid", payment };
  if (payment.status !== "pending") return { outcome: "failed", payment };

  const gateway = payment.provider === "admin" ? null : gatewayFor(payment.provider as PaymentProviderId);
  if (!gateway) return { outcome: "failed", payment };

  const verified = await gateway.verify({ payment, query });
  if (!verified.ok) {
    if (verified.reason === "CANCELLED") {
      await payments.markFailed(payment.id);
      return { outcome: "cancelled", payment: { ...payment, status: "failed" } };
    }
    // Could not confirm with the gateway (network error, mismatch): the payment stays pending so staff can check
    // it in the gateway panel, and the customer sees a "not confirmed" page.
    console.error(`[payment] ${payment.provider} verify failed for ${payment.id}: ${verified.error ?? "unknown"}`);
    return { outcome: "failed", payment };
  }

  const paid = await payments.markPaid(payment.id, verified.refId);
  if (!paid) return { outcome: "already_paid", payment }; // a parallel callback settled it first
  const done = await fulfilPaidReservation(payment.reservationId);
  if (!done.ok) {
    console.error(`[payment] paid ${payment.id} but the booking could not be confirmed: ${done.code}`);
    return { outcome: "refund_needed", payment: paid };
  }
  return { outcome: "paid", payment: paid };
}

// ------------------------------------------------------------------------------------------------ staff

// Staff received the money (cash / card transfer / phone booking): record it and confirm the booking.
export async function recordStaffPayment(r: Reservation): Promise<FulfilResult> {
  const payments = getPaymentStore();
  const p = await payments.create({ reservationId: r.id, provider: "admin", amount: r.total });
  await payments.markPaid(p.id, "");
  return fulfilPaidReservation(r.id);
}

// The money was given back (outside the app): note it on the payment and the booking; a booking that still holds
// devices is cancelled, because a refunded daypass is void.
export async function recordStaffRefund(reservationId: string): Promise<boolean> {
  const payments = getPaymentStore();
  const paid = (await payments.listForReservation(reservationId)).find((p) => p.status === "paid");
  if (paid) await payments.markRefunded(paid.id);
  const r = await getStore().update(reservationId, (cur) => {
    if (cur.paymentStatus !== "paid" && cur.paymentStatus !== "refund_needed") {
      return { error: { code: "INVALID_STATE", message: "برای این رزرو پرداختی ثبت نشده است." } };
    }
    return { patch: { paymentStatus: "refunded", ...(["confirmed", "checked_in", "awaiting_payment", "pending"].includes(cur.status) ? { status: "cancelled" as const } : {}) } };
  });
  return r.ok;
}

// ------------------------------------------------------------------------------------------------ messages

export function daypassSummary(r: Pick<Reservation, "packageName" | "date" | "startHour" | "hours" | "daypassTiers" | "tier" | "total">): string {
  return [
    `${r.packageName || "Daypass"} (${tierNames(r.daypassTiers && r.daypassTiers.length ? r.daypassTiers : [r.tier])})`,
    `${formatJalaliShort(r.date)} ${formatTimeRange(r.startHour, r.hours)}`,
    `مبلغ: ${formatToman(r.total)}`,
  ].join("\n");
}

export const daypassCustomerText = (r: Reservation): string =>
  [`${SITE.name}: رزرو daypass شما تأیید شد.`, daypassSummary(r), `کد رزرو: ${toPersianDigits(r.serial)}`].join("\n");

export const daypassManagementText = (r: Reservation): string =>
  [`daypass جدید ${toPersianDigits(r.serial)} (پرداخت شد)`, `${r.name} - ${r.phone || "بدون تلفن"}`, daypassSummary(r)].join("\n");

// Best effort: a failed SMS never undoes a paid booking.
async function notifyDaypassConfirmed(r: Reservation): Promise<void> {
  await notifyManagement(daypassManagementText(r)).catch(() => undefined);
  if (r.phone) await getSmsClient()?.send(r.phone, daypassCustomerText(r)).catch(() => undefined);
}
