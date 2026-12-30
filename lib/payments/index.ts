import { fakeAllowed, paymentProvider, zarinpal } from "./config";
import { fakeGateway, manualGateway, zarinpalGateway } from "./gateways";
import type { PaymentGateway, PaymentProviderId } from "./types";

// The adapter for a provider id, or null when it cannot be used (fake in production, zarinpal without a merchant id).
export function gatewayFor(id: PaymentProviderId): PaymentGateway | null {
  if (id === "fake") return fakeAllowed() ? fakeGateway : null;
  if (id === "zarinpal") return zarinpal().merchantId ? zarinpalGateway : null;
  return manualGateway;
}

// The gateway new payments go through (chosen by PAYMENT_PROVIDER).
export const activeGateway = (): PaymentGateway | null => gatewayFor(paymentProvider());
