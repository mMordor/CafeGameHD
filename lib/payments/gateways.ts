// The gateway adapters. To add another gateway, write one object with start() and verify() and register it in
// gatewayFor() (lib/payments/index.ts); nothing else changes.
import { manualInstructions, zarinpal } from "./config";
import type { PaymentGateway } from "./types";

// ---- fake: for development and tests. start() sends the customer to our own /pay/fake page where they press
// "pay" or "cancel"; verify() trusts that choice. NEVER enabled in production unless PAYMENT_ALLOW_FAKE=true.
export const fakeGateway: PaymentGateway = {
  id: "fake",
  async start({ paymentId }) {
    return { ok: true, authority: `fake-${paymentId}`, redirectUrl: `/pay/fake/${paymentId}` };
  },
  async verify({ payment, query }) {
    return query.status === "ok"
      ? { ok: true, refId: `FAKE-${payment.id.slice(0, 8)}` }
      : { ok: false, reason: "CANCELLED" };
  },
};

// ---- manual: no gateway. The customer pays by card transfer / at the venue and an admin confirms the payment in
// the dashboard. start() only shows the instructions; verify() is never used.
export const manualGateway: PaymentGateway = {
  id: "manual",
  async start() {
    return { ok: true, authority: "", manual: { instructions: manualInstructions() } };
  },
  async verify() {
    return { ok: false, reason: "FAILED", error: "manual payments are confirmed by an admin" };
  },
};

// ---- zarinpal (API v4). NOT verified against the live service by the developer: test it with the gateway's
// sandbox / a small real payment before going live. Amounts are sent in RIALS (toman x 10).
async function zarinpalCall(path: string, body: unknown): Promise<{ data: Record<string, unknown> | null; errors: unknown }> {
  const res = await fetch(`${zarinpal().baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { data?: unknown; errors?: unknown };
  const data = json.data && typeof json.data === "object" && !Array.isArray(json.data) ? (json.data as Record<string, unknown>) : null;
  return { data, errors: json.errors };
}

export const zarinpalGateway: PaymentGateway = {
  id: "zarinpal",
  async start({ amount, description, mobile, callbackUrl }) {
    const { merchantId, baseUrl } = zarinpal();
    if (!merchantId) return { ok: false, error: "ZARINPAL_MERCHANT_ID is not set" };
    try {
      const { data, errors } = await zarinpalCall("/pg/v4/payment/request.json", {
        merchant_id: merchantId,
        amount: amount * 10,
        callback_url: callbackUrl,
        description,
        metadata: mobile ? { mobile } : {},
      });
      if (data && data.code === 100 && typeof data.authority === "string") {
        return { ok: true, authority: data.authority, redirectUrl: `${baseUrl}/pg/StartPay/${data.authority}` };
      }
      return { ok: false, error: `gateway refused the request: ${JSON.stringify(errors ?? data)}` };
    } catch (e) {
      return { ok: false, error: `gateway unreachable: ${e instanceof Error ? e.message : String(e)}` };
    }
  },
  async verify({ payment, query }) {
    if (query.Status !== "OK") return { ok: false, reason: "CANCELLED" };
    if (!query.Authority || query.Authority !== payment.authority) return { ok: false, reason: "FAILED", error: "authority mismatch" };
    const { merchantId } = zarinpal();
    if (!merchantId) return { ok: false, reason: "FAILED", error: "ZARINPAL_MERCHANT_ID is not set" };
    try {
      const { data, errors } = await zarinpalCall("/pg/v4/payment/verify.json", {
        merchant_id: merchantId,
        amount: payment.amount * 10,
        authority: payment.authority,
      });
      // 100 = verified now, 101 = already verified earlier
      if (data && (data.code === 100 || data.code === 101)) return { ok: true, refId: String(data.ref_id ?? "") };
      return { ok: false, reason: "FAILED", error: JSON.stringify(errors ?? data) };
    } catch (e) {
      return { ok: false, reason: "FAILED", error: e instanceof Error ? e.message : String(e) };
    }
  },
};
