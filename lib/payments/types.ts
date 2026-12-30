// Online payment of daypass bookings. Amounts are in TOMAN everywhere in the app (gateways that want rials are
// converted inside their own adapter).
export type PaymentProviderId = "fake" | "manual" | "zarinpal";
// "admin" = recorded by staff (a booking taken by phone, or an admin confirming a transfer); not a gateway.
export type PaymentSource = PaymentProviderId | "admin";
export type PaymentState = "pending" | "paid" | "failed" | "refunded";

export type Payment = {
  id: string;
  reservationId: string;
  provider: PaymentSource;
  amount: number;
  status: PaymentState;
  authority: string; // the gateway's transaction token
  refId: string; // the gateway's reference after a successful payment
  createdAt: string;
  paidAt: string | null;
};

export type StartInput = { paymentId: string; amount: number; description: string; mobile: string; callbackUrl: string };
export type StartResult =
  | { ok: true; authority: string; redirectUrl?: string; manual?: { instructions: string } }
  | { ok: false; error: string };

export type VerifyInput = { payment: Payment; query: Record<string, string> };
export type VerifyResult = { ok: true; refId: string } | { ok: false; reason: "CANCELLED" | "FAILED"; error?: string };

// A gateway adapter: how to start a payment and how to check its outcome when the customer comes back.
export interface PaymentGateway {
  id: PaymentProviderId;
  start(input: StartInput): Promise<StartResult>;
  verify(input: VerifyInput): Promise<VerifyResult>;
}
