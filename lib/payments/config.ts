// Payment settings (server only: nothing here is sent to the browser). Read from the environment on every call.
//
//   PAYMENT_PROVIDER            manual (default) | fake | zarinpal
//   PAYMENT_HOLD_MINUTES        how long an unpaid daypass keeps its devices (default 15; 180 for "manual")
//   PAYMENT_MANUAL_INSTRUCTIONS text shown for the "manual" provider (card number, how to tell the venue...)
//   PAYMENT_ALLOW_FAKE          "true" to allow the fake gateway in production (it is always allowed in development)
//   ZARINPAL_MERCHANT_ID        merchant id of the Zarinpal account (the venue owner's)
//   ZARINPAL_BASE_URL           default https://payment.zarinpal.com (change it to use the gateway's sandbox)
//   SITE_URL                    public address of the site, e.g. https://example.com (the callback address is built from it;
//                               without it the address of the incoming request is used)
import type { PaymentProviderId } from "./types";

const PROVIDERS: readonly PaymentProviderId[] = ["manual", "fake", "zarinpal"];

export function paymentProvider(): PaymentProviderId {
  const v = (process.env.PAYMENT_PROVIDER ?? "manual").trim().toLowerCase();
  return (PROVIDERS as readonly string[]).includes(v) ? (v as PaymentProviderId) : "manual";
}

export function holdMinutes(): number {
  const n = Number(process.env.PAYMENT_HOLD_MINUTES);
  if (Number.isFinite(n) && n >= 1) return Math.floor(n);
  return paymentProvider() === "manual" ? 180 : 15;
}

export const fakeAllowed = (): boolean => process.env.NODE_ENV !== "production" || process.env.PAYMENT_ALLOW_FAKE === "true";

export const manualInstructions = (): string =>
  (process.env.PAYMENT_MANUAL_INSTRUCTIONS ?? "").trim() ||
  "برای پرداخت با مجموعه هماهنگ کنید. پس از دریافت مبلغ، رزرو شما تأیید می‌شود.";

export const zarinpal = () => ({
  merchantId: (process.env.ZARINPAL_MERCHANT_ID ?? "").trim(),
  baseUrl: (process.env.ZARINPAL_BASE_URL ?? "https://payment.zarinpal.com").replace(/\/+$/, ""),
});

// Address the customer's browser returns to after paying.
export function siteBaseUrl(req?: Request): string {
  const configured = (process.env.SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  return req ? new URL(req.url).origin : "http://localhost:3000";
}
