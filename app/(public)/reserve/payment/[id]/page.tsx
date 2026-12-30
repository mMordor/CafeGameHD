import Link from "next/link";
import type { Metadata } from "next";
import TiersHydrator from "@/components/TiersHydrator";
import { allTiers } from "@/lib/config";
import { tierNames } from "@/lib/daypass";
import { formatJalaliShort, formatTimeRange, formatToman, toPersianDigits } from "@/lib/format";
import { getPaymentStore, getStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";
import { ensureTiers } from "@/lib/storage/tierRegistry";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "نتیجه‌ی پرداخت | GameZone", robots: { index: false } };

type View = { tone: "ok" | "wait" | "bad"; title: string; text: string };

// What the customer sees after returning from the payment gateway. It only reads the real state from the database
// (the callback route has already verified the payment); it never trusts the address of the page.
export default async function PaymentResultPage({ params }: { params: { id: string } }) {
  await ensureTiers().catch(() => undefined);
  const payment = isUuid(params.id) ? await getPaymentStore().get(params.id).catch(() => null) : null;
  const r = payment ? await getStore().getById(payment.reservationId).catch(() => null) : null;

  let view: View;
  if (!payment || !r) {
    view = { tone: "bad", title: "پرداخت پیدا نشد", text: "این نشانی معتبر نیست یا منقضی شده است." };
  } else if (r.paymentStatus === "refund_needed") {
    view = {
      tone: "bad",
      title: "پرداخت دریافت شد، اما رزرو ثبت نشد",
      text: "ظرفیت این تاریخ در فاصله‌ی پرداخت پر شد. مبلغ شما بازگردانده می‌شود؛ برای پیگیری با مجموعه تماس بگیرید.",
    };
  } else if (payment.status === "paid" || r.paymentStatus === "paid") {
    view = { tone: "ok", title: "پرداخت موفق بود و رزرو شما ثبت شد", text: "کد رزرو را هنگام مراجعه همراه داشته باشید." };
  } else if (payment.status === "failed") {
    view = { tone: "bad", title: "پرداخت انجام نشد", text: "اگر مبلغی از حساب شما کسر شده، تا چند ساعت دیگر بازگردانده می‌شود. می‌توانید دوباره رزرو کنید." };
  } else {
    view = { tone: "wait", title: "پرداخت هنوز تأیید نشده است", text: "اگر پرداخت کرده‌اید چند دقیقه صبر کنید و صفحه را تازه کنید، یا با مجموعه تماس بگیرید." };
  }

  const color = view.tone === "ok" ? "#34d399" : view.tone === "wait" ? "#fbbf24" : "#fb7185";
  return (
    <main style={{ minHeight: "100svh", display: "grid", placeItems: "center", padding: "6rem 1rem 3rem", color: "var(--fg, #fff)" }}>
      <TiersHydrator tiers={allTiers()} />
      <section
        style={{ width: "100%", maxWidth: "30rem", borderRadius: "1.5rem", padding: "2rem 1.5rem", background: "var(--panel-bg, rgba(18,10,31,0.7))", border: "1px solid var(--panel-border, rgba(255,255,255,0.16))", textAlign: "center" }}
        aria-live="polite"
      >
        <div style={{ width: 56, height: 56, borderRadius: 999, margin: "0 auto 1rem", display: "grid", placeItems: "center", fontSize: 28, background: `${color}22`, border: `1px solid ${color}66`, color }}>
          {view.tone === "ok" ? "✓" : view.tone === "wait" ? "…" : "!"}
        </div>
        <h1 style={{ fontSize: "1.25rem", fontWeight: 800, margin: "0 0 0.5rem" }}>{view.title}</h1>
        <p style={{ margin: 0, opacity: 0.8, lineHeight: 1.9, fontSize: "0.95rem" }}>{view.text}</p>

        {payment && r && (
          <dl style={{ margin: "1.5rem 0 0", display: "grid", gap: "0.6rem", textAlign: "right", fontSize: "0.9rem" }}>
            <Row k="پکیج" v={`${r.packageName || "Daypass"} (${tierNames(r.daypassTiers?.length ? r.daypassTiers : [r.tier])})`} />
            <Row k="تاریخ" v={formatJalaliShort(r.date)} />
            <Row k="ساعت" v={formatTimeRange(r.startHour, r.hours)} />
            <Row k="مبلغ" v={formatToman(payment.amount)} />
            {payment.status === "paid" && payment.refId && <Row k="کد پیگیری پرداخت" v={payment.refId} ltr />}
            {(r.status === "confirmed" || r.status === "checked_in") && <Row k="کد رزرو" v={toPersianDigits(r.serial)} strong />}
          </dl>
        )}

        <div style={{ marginTop: "1.75rem" }}>
          <Link href="/reserve" className="nav-cta" style={{ display: "inline-block" }}>
            بازگشت به صفحه‌ی رزرو
          </Link>
        </div>
      </section>
    </main>
  );
}

function Row({ k, v, ltr, strong }: { k: string; v: string; ltr?: boolean; strong?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "0.4rem" }}>
      <dt style={{ opacity: 0.65 }}>{k}</dt>
      <dd style={{ margin: 0, fontWeight: strong ? 800 : 600, direction: ltr ? "ltr" : undefined }}>{v}</dd>
    </div>
  );
}
