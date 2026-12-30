// Shared pieces of the "reserve → verify phone by SMS → confirmed" flow (no online payment).
//
//   create    POST /api/reservations          pending reservation (capacity + serial held) + SMS code
//   resend    POST /api/reservations/resend   new SMS code for a still-pending reservation
//   verify    POST /api/reservations/verify   right code → confirmed + management SMS;
//                                             too many wrong codes or deadline passed → expired
import { holdMinutes } from "./payments/config";
import { OTP, SITE, getTier } from "./config";
import { formatJalaliShort, formatTimeRange, formatToman, toPersianDigits } from "./format";
import { generateCode, hashCode } from "./domain/otp";
import type { Reservation } from "./domain/reservation";
import { getSmsClient } from "./sms";
import { getOtpStore, getStore } from "./storage";

export type IssueOtpResult = { ok: true; expiresInSec: number } | { ok: false; reason: "SMS_UNAVAILABLE" | "SEND_FAILED" };

// Texts a one-time code and stores only its hash. The newest code for a phone replaces older ones.
//  - Melipayamak OTP service: the provider generates the code (panel wording) and returns it.
//  - Otherwise (dry-run, MELIPAYAMAK_OTP_SERVICE=false): we generate the code and send it as plain SMS.
export async function issueOtp(phone: string, purpose = "رزرو"): Promise<IssueOtpResult> {
  const sms = getSmsClient();
  if (!sms) return { ok: false, reason: "SMS_UNAVAILABLE" };

  let code: string;
  if (sms.requestOtp) {
    const r = await sms.requestOtp(phone);
    if (!r.ok) {
      console.error(`[otp] provider otp failed: ${r.error}`);
      return { ok: false, reason: "SEND_FAILED" };
    }
    code = r.code;
  } else {
    code = generateCode();
    const text = `کد تأیید ${purpose} ${SITE.name}: ${code}\nاعتبار: ${OTP.ttlMinutes} دقیقه`;
    const res = await sms.send(phone, text);
    if (!res.ok) {
      console.error(`[otp] sms send failed: ${res.error}`);
      return { ok: false, reason: "SEND_FAILED" };
    }
  }

  const expiresAt = new Date(Date.now() + OTP.ttlMinutes * 60_000).toISOString();
  await getOtpStore().create({ phone, codeHash: hashCode(phone, code), expiresAt });
  return { ok: true, expiresInSec: OTP.ttlMinutes * 60 };
}

// pending → expired (releases capacity and the serial). Harmless when it is no longer pending.
export async function expirePending(id: string): Promise<void> {
  await getStore().update(id, (cur) =>
    cur.status === "pending"
      ? { patch: { status: "expired" } }
      : { error: { code: "INVALID_STATE", message: "رزرو دیگر در انتظار تأیید نیست." } }
  );
}

// pending → confirmed; fails (INVALID_STATE) when the reservation was already expired/cancelled.
export function confirmPending(id: string) {
  return getStore().update(id, (cur) => {
    if (cur.status !== "pending") return { error: { code: "INVALID_STATE", message: "رزرو دیگر در انتظار تأیید نیست." } };
    return { patch: { status: "confirmed" } };
  });
}

// pending -> awaiting_payment (a daypass whose phone number is verified): the devices stay held until the payment
// deadline. Fails (INVALID_STATE) when the booking expired meanwhile.
export function awaitPayment(id: string) {
  const deadline = new Date(Date.now() + holdMinutes() * 60_000).toISOString();
  return getStore().update(id, (cur) => {
    if (cur.status !== "pending") return { error: { code: "INVALID_STATE", message: "رزرو دیگر در انتظار تأیید نیست." } };
    return { patch: { status: "awaiting_payment", paymentExpiresAt: deadline, paymentStatus: "pending" } };
  });
}

// SMS for the venue staff (manager + admin) so they can phone the customer.
export function managementText(r: Pick<Reservation, "serial" | "name" | "phone" | "tier" | "seatCount" | "date" | "startHour" | "hours" | "total" | "note">): string {
  const lines = [
    `رزرو جدید ${toPersianDigits(r.serial)} (شماره تأیید شد)`,
    `${r.name} - ${r.phone}`,
    `${getTier(r.tier).nameFa} ×${toPersianDigits(r.seatCount)}`,
    `${formatJalaliShort(r.date)} ${formatTimeRange(r.startHour, r.hours)}`,
    `مبلغ: ${formatToman(r.total)}`,
  ];
  if (r.note) lines.push(`توضیح: ${r.note.slice(0, 60)}`);
  lines.push("لطفاً با مشتری تماس بگیرید.");
  return lines.join("\n");
}
