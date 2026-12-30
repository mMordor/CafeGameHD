// OTP generation and hashing. The raw code is NEVER persisted — otp_verifications stores only
// its HMAC (see db/schema.sql: "Never store the original OTP code").
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { OTP } from "../config";

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET (16+ random characters) must be set in production.");
  return "dev-only-secret-change-me";
}

// `nowMs` injectable for tests.
export function generateCode(nowMs?: number): string {
  // randomInt avoids modulo bias. The seed parameter only exists to keep the signature symmetric
  // with other injectable helpers; tests stub this function itself.
  void nowMs;
  return String(randomInt(0, 10 ** OTP.codeLength)).padStart(OTP.codeLength, "0");
}

// Hash binds the code to the phone so a code sent to A cannot verify B.
export function hashCode(phone: string, code: string): string {
  return createHmac("sha256", secret()).update(`otp:${phone}:${code}`).digest("base64url");
}

export function codeMatches(phone: string, code: string, storedHash: string): boolean {
  const a = Buffer.from(hashCode(phone, code));
  const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}
