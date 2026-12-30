// SMS entry point. Returns a real Melipayamak client when an API key exists; in development
// without credentials it returns a dry-run client that only logs, so the whole OTP flow stays
// testable. In production the OTP route refuses to run when SMS is not configured.
import { normalizePhone } from "../phone";
import { createMelipayamak } from "./melipayamak";
import type { SmsClient, SmsSendResult } from "./melipayamak";

const isProd = () => process.env.NODE_ENV === "production";

export function smsConfigured(): boolean {
  return !!process.env.MELIPAYAMAK_API_KEY;
}

const dryRun: SmsClient = {
  kind: "dry-run",
  async send(to, text): Promise<SmsSendResult> {
    console.log(`[sms:dry-run] to=${to} text=${JSON.stringify(text)}`);
    return { ok: true };
  },
};

const g = globalThis as unknown as { __gzSms?: SmsClient };

export function getSmsClient(): SmsClient | null {
  if (g.__gzSms) return g.__gzSms;
  if (smsConfigured()) {
    g.__gzSms = createMelipayamak({
      apiKey: process.env.MELIPAYAMAK_API_KEY as string,
      otpApiKey: process.env.MELIPAYAMAK_OTP_API_KEY || undefined,
      from: process.env.MELIPAYAMAK_FROM ?? "",
      useOtpService: process.env.MELIPAYAMAK_OTP_SERVICE !== "false",
    });
    return g.__gzSms;
  }
  if (isProd()) return null; // production must not silently skip real SMS
  g.__gzSms = dryRun;
  return g.__gzSms;
}

// Test helper.
export function resetSmsClient() {
  g.__gzSms = undefined;
}

// MANAGEMENT_NOTIFY_PHONE may hold several numbers (manager + admin), separated by commas.
export function managementNumbers(raw: string = process.env.MANAGEMENT_NOTIFY_PHONE ?? ""): string[] {
  const out: string[] = [];
  for (const part of raw.split(/[,;،\s]+/)) {
    const t = part.trim();
    if (!t) continue;
    const n = normalizePhone(t) ?? t;
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

// Best-effort management notification to every configured number (never throws into the caller's
// flow). Always a plain SMS from MELIPAYAMAK_FROM (never the OTP service).
export async function notifyManagement(text: string): Promise<void> {
  const numbers = managementNumbers();
  const client = getSmsClient();
  if (numbers.length === 0 || !client) {
    console.log(`[sms:management-unavailable] text=${JSON.stringify(text)}`);
    return;
  }
  const results = await Promise.allSettled(numbers.map((to) => client.send(to, text)));
  results.forEach((r, i) => {
    if (r.status === "rejected") console.error(`[sms:management] send #${i + 1} threw: ${String(r.reason)}`);
    else if (!r.value.ok) console.error(`[sms:management] send #${i + 1} failed: ${r.value.error}`);
  });
}
