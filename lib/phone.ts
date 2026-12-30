// Iranian mobile-number normalization. The OTP flow and the "phone verified" gate compare numbers
// in one canonical shape: 09xxxxxxxxx (11 digits, leading 0). Persian/Arabic digits are converted.
import { normalizeDigits } from "./format";

export function normalizePhone(input: unknown): string | null {
  let s = normalizeDigits(String(input ?? "")).replace(/[\s\-()]/g, "").trim();
  if (s === "") return null;
  s = s.replace(/^\+98/, "0").replace(/^0098/, "0").replace(/^\+/, "0").replace(/^98(?=9)/, "0");
  if (/^9\d{9}$/.test(s)) s = `0${s}`;
  return /^09\d{9}$/.test(s) ? s : null;
}
