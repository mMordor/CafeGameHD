// Checks the SMS code of a pending event registration (same rules as the reservation flow:
// OTP.maxAttempts wrong entries per code, the newest code for a phone is the only valid one).
import { OTP } from "../config";
import { codeMatches } from "../domain/otp";
import { getOtpStore } from "../storage";

export type OtpCheck =
  | { ok: true; recordId: string }
  | { ok: false; status: number; code: "OTP_EXPIRED" | "OTP_INVALID" | "OTP_EXHAUSTED"; message: string; exhausted: boolean };

export async function checkOtp(phone: string, code: string): Promise<OtpCheck> {
  const otps = getOtpStore();
  const exhausted: OtpCheck = {
    ok: false, status: 410, code: "OTP_EXHAUSTED", exhausted: true,
    message: "تعداد تلاش‌های ناموفق بیش از حد مجاز بود و ثبت‌نام لغو شد. لطفاً دوباره ثبت‌نام کنید.",
  };
  const record = await otps.latestActive(phone);
  if (!record || record.expiresAt < new Date().toISOString()) {
    return { ok: false, status: 400, code: "OTP_EXPIRED", exhausted: false, message: "کد منقضی شده است. کد جدید دریافت کنید." };
  }
  if (record.attempts >= OTP.maxAttempts) return exhausted;
  if (!codeMatches(phone, code, record.codeHash)) {
    const attempts = await otps.bumpAttempts(record.id);
    if (attempts >= OTP.maxAttempts) return exhausted;
    return { ok: false, status: 400, code: "OTP_INVALID", exhausted: false, message: `کد اشتباه است. ${OTP.maxAttempts - attempts} تلاش باقی مانده.` };
  }
  return { ok: true, recordId: record.id };
}
