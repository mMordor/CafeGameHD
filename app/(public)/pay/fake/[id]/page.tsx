import { notFound } from "next/navigation";
import { formatToman } from "@/lib/format";
import { fakeAllowed } from "@/lib/payments/config";
import { getPaymentStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";

export const dynamic = "force-dynamic";

// The stand-in for a payment gateway page (PAYMENT_PROVIDER=fake): for development and tests only. It is not
// reachable in production unless PAYMENT_ALLOW_FAKE=true.
export default async function FakeGatewayPage({ params }: { params: { id: string } }) {
  if (!fakeAllowed() || !isUuid(params.id)) notFound();
  const payment = await getPaymentStore().get(params.id).catch(() => null);
  if (!payment || payment.provider !== "fake" || payment.status !== "pending") notFound();

  const link = (status: "ok" | "failed") => `/api/payments/callback?pid=${payment.id}&status=${status}`;
  const btn = { display: "block", padding: "0.9rem 1rem", borderRadius: 14, fontWeight: 800, textAlign: "center" as const, textDecoration: "none" };
  return (
    <main style={{ minHeight: "100svh", display: "grid", placeItems: "center", padding: "6rem 1rem 3rem", color: "#fff" }}>
      <section style={{ width: "100%", maxWidth: "26rem", borderRadius: "1.5rem", padding: "2rem 1.5rem", background: "rgba(18,10,31,0.85)", border: "1px solid rgba(255,255,255,0.16)", textAlign: "center" }}>
        <p style={{ margin: 0, fontSize: 12, letterSpacing: 2, opacity: 0.6 }}>درگاه آزمایشی (فقط توسعه)</p>
        <h1 style={{ fontSize: "1.3rem", margin: "0.75rem 0 0.25rem" }}>{formatToman(payment.amount)}</h1>
        <p style={{ margin: "0 0 1.5rem", opacity: 0.7, fontSize: 14 }}>این صفحه جای درگاه واقعی است.</p>
        <div style={{ display: "grid", gap: "0.75rem" }}>
          <a href={link("ok")} style={{ ...btn, background: "#34d399", color: "#06281d" }}>پرداخت موفق</a>
          <a href={link("failed")} style={{ ...btn, background: "rgba(255,255,255,0.1)", color: "#fff" }}>انصراف / ناموفق</a>
        </div>
      </section>
    </main>
  );
}
