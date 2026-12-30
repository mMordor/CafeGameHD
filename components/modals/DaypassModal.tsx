"use client";

// Buying a daypass online: pick a date and a package -> name + phone -> SMS code -> pay.
// The package decides the hours, the devices (one of EACH included type is held) and the fixed price; the date is the
// only choice. A package is only offered when the whole window is free on every device type it includes.
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import DateStrip from "../DateStrip";
import { SITE } from "@/lib/config";
import { formatTimeRange, formatToman, normalizeDigits, toPersianDigits } from "@/lib/format";
import { businessNow } from "@/lib/time";

type Pkg = {
  id: string;
  name: string;
  startHour: number;
  endHour: number;
  hours: number;
  price: number;
  tiers: { id: string; nameFa: string }[];
  available: boolean;
  reason: string | null;
  message: string | null;
};
type Step = "form" | "otp" | "pay" | "manual";

const RESEND_SECONDS = 90;
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());

export default function DaypassModal({ onClose }: { onClose: () => void }) {
  const now = useMemo(() => businessNow(), []);
  const [date, setDate] = useState(now.date);
  const [packages, setPackages] = useState<Pkg[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [pkgId, setPkgId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [step, setStep] = useState<Step>("form");
  const [serial, setSerial] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [payBy, setPayBy] = useState<number | null>(null);
  const [manualText, setManualText] = useState("");
  const keyRef = useRef(newKey());
  const dialogRef = useRef<HTMLDivElement>(null);

  // Availability of every package on the chosen date (checked on the server, on every device type of the package).
  useEffect(() => {
    const ctrl = new AbortController();
    setPackages(null);
    setLoadError("");
    fetch(`/api/daypass?date=${date}`, { signal: ctrl.signal })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) return setLoadError(d.error ?? "دریافت پکیج‌ها انجام نشد.");
        setPackages(d.packages as Pkg[]);
      })
      .catch((e) => e.name !== "AbortError" && setLoadError("اتصال به سرور برقرار نشد."));
    return () => ctrl.abort();
  }, [date]);

  const selected = packages?.find((p) => p.id === pkgId && p.available) ?? null;
  // Keep the choice only while it stays available on the chosen date.
  useEffect(() => {
    if (packages && pkgId && !packages.some((p) => p.id === pkgId && p.available)) setPkgId("");
  }, [packages, pkgId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    dialogRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const minutesLeft = payBy ? Math.max(1, Math.ceil((payBy - Date.now()) / 60_000)) : null;

  async function post(url: string, body: unknown, extra: Record<string, string> = {}) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...extra }, body: JSON.stringify(body) });
    return { res, data: await res.json().catch(() => ({})) };
  }

  function fail(message?: string) {
    keyRef.current = newKey();
    setSerial("");
    setStep("form");
    setError(message ?? "مهلت رزرو تمام شد. لطفاً دوباره تلاش کنید.");
    setDate((d) => d); // refresh nothing, but the list below is re-fetched by the next date change
  }

  // Step 1: create the pending booking; the server texts the code.
  async function submitForm(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (!selected) return setError("یک پکیج قابل رزرو را انتخاب کنید.");
    if (name.trim().length < 2) return setError("نام و نام خانوادگی را وارد کنید.");
    if (!/^09\d{9}$/.test(normalizeDigits(phone).replace(/\s/g, ""))) return setError("شماره موبایل معتبر وارد کنید (مثل ۰۹۱۲۳۴۵۶۷۸۹).");
    setBusy(true);
    try {
      const { res, data } = await post(
        "/api/daypass",
        { packageId: selected.id, date, name, phone: normalizeDigits(phone), website, expectedTotal: selected.price },
        { "Idempotency-Key": keyRef.current }
      );
      if ((res.status === 201 || res.status === 200) && data.reservation?.serial) {
        setSerial(String(data.reservation.serial));
        setStep("otp");
        setCode("");
        setResendIn(RESEND_SECONDS);
        return;
      }
      keyRef.current = newKey();
      setError(data.error ?? "ثبت رزرو انجام نشد. دوباره تلاش کنید.");
      if (res.status === 409 || res.status === 400) setDate((d) => d);
    } catch {
      keyRef.current = newKey();
      setError("اتصال به سرور برقرار نشد. اینترنت خود را بررسی کنید.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (busy || resendIn > 0) return;
    setBusy(true);
    setError("");
    try {
      const { res, data } = await post("/api/reservations/resend", { phone: normalizeDigits(phone), serial });
      if (res.status === 410) return fail(data.error);
      if (!res.ok) return setError(data.error ?? "ارسال کد انجام نشد.");
      setCode("");
      setResendIn(RESEND_SECONDS);
    } catch {
      setError("ارسال کد انجام نشد. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }

  // Step 2: verify the code. The booking is then held for the payment.
  async function verify(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (normalizeDigits(code).replace(/\D/g, "").length < 3) return setError("کد پیامک‌شده را وارد کنید.");
    setBusy(true);
    try {
      const { res, data } = await post("/api/reservations/verify", { phone: normalizeDigits(phone), serial, code });
      if (res.ok && data.payment?.required) {
        const by = data.reservation?.verifyBy ? Date.parse(data.reservation.verifyBy) : NaN;
        setPayBy(Number.isFinite(by) ? by : null);
        setStep("pay");
        return;
      }
      if (res.status === 409 && data.code === "AWAITING_PAYMENT") return setStep("pay"); // already verified
      if (res.status === 410) return fail(data.error);
      setError(data.error ?? "تأیید انجام نشد. دوباره تلاش کنید.");
    } catch {
      setError("اتصال به سرور برقرار نشد. اینترنت خود را بررسی کنید.");
    } finally {
      setBusy(false);
    }
  }

  // Step 3: ask for the payment and send the customer to the gateway (or show the manual instructions).
  async function pay() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const { res, data } = await post("/api/payments/start", { phone: normalizeDigits(phone), serial });
      if (res.status === 410) return fail(data.error);
      if (!res.ok) return setError(data.error ?? "شروع پرداخت انجام نشد.");
      if (data.payBy) setPayBy(Date.parse(data.payBy));
      if (data.redirectUrl) {
        window.location.href = data.redirectUrl;
        return; // leaving the page: keep the button disabled
      }
      if (data.manual) {
        setManualText(String(data.manual.instructions ?? ""));
        setStep("manual");
      }
    } catch {
      setError("اتصال به سرور برقرار نشد. اینترنت خود را بررسی کنید.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="daypass-title" ref={dialogRef} tabIndex={-1}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="بستن">
          ×
        </button>

        {step === "manual" ? (
          <section className="result-card modal-result" aria-live="polite">
            <p className="result-badge ok">در انتظار پرداخت</p>
            <h2 id="daypass-title">رزرو شما ثبت شد و منتظر پرداخت است</h2>
            <p className="result-serial ltr">{toPersianDigits(serial)}</p>
            <p className="result-body">
              {manualText} مبلغ: <strong>{formatToman(selected?.price ?? 0)}</strong>. کد رزرو را هنگام پرداخت اعلام کنید.
              {minutesLeft !== null && <> اگر تا {toPersianDigits(minutesLeft)} دقیقه‌ی دیگر پرداخت نشود، رزرو آزاد می‌شود.</>}
            </p>
            <div className="result-actions">
              <button type="button" className="btn-primary" onClick={onClose}>بستن</button>
            </div>
          </section>
        ) : step === "pay" ? (
          <div>
            <h2 id="daypass-title">پرداخت</h2>
            <p className="otp-lead">
              شماره‌ی شما تأیید شد. برای نهایی‌شدن رزرو، مبلغ پکیج را پرداخت کنید.
              {minutesLeft !== null && <> دستگاه‌ها تا {toPersianDigits(minutesLeft)} دقیقه‌ی دیگر برای شما نگه داشته می‌شوند.</>}
            </p>
            {selected && <Summary pkg={selected} date={date} />}
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-foot">
              <p className="muted">پس از پرداخت موفق، رزرو ثبت می‌شود و پیامک تأیید برای شما ارسال می‌شود.</p>
              <button type="button" className="btn-primary" onClick={pay} disabled={busy}>
                {busy ? "در حال انتقال…" : `پرداخت ${formatToman(selected?.price ?? 0)}`}
                <span className="plus" aria-hidden="true">+</span>
              </button>
            </div>
          </div>
        ) : step === "otp" ? (
          <form onSubmit={verify} noValidate>
            <h2 id="daypass-title">تأیید شماره موبایل</h2>
            <p className="otp-lead">
              کد تأیید به شماره <strong className="ltr">{normalizeDigits(phone)}</strong> پیامک شد. پس از تأیید، به مرحله‌ی پرداخت می‌روید.
            </p>
            <label className="field">
              <span className="field-label">کد تأیید</span>
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" dir="ltr" className="ltr-input otp-code" maxLength={10} placeholder="کد پیامکی" autoFocus />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="otp-actions">
              <button type="button" className="otp-link" onClick={() => setStep("form")} disabled={busy}>تغییر شماره / ویرایش</button>
              <button type="button" className="otp-link" onClick={resend} disabled={busy || resendIn > 0}>
                {resendIn > 0 ? `ارسال مجدد کد (${toPersianDigits(resendIn)} ثانیه)` : "ارسال مجدد کد"}
              </button>
            </div>
            <div className="modal-foot">
              <span />
              <button className="btn-primary" disabled={busy}>
                {busy ? "در حال بررسی…" : "تأیید و ادامه"}
                <span className="plus" aria-hidden="true">+</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={submitForm} noValidate>
            <h2 id="daypass-title">خرید daypass</h2>
            <p className="muted">یک پکیج با ساعت و قیمت ثابت؛ فقط تاریخ را انتخاب می‌کنید.</p>

            <div className="field">
              <span className="field-label">تاریخ</span>
              <DateStrip value={date} onChange={setDate} from={now.date} days={SITE.onlineWindowDays} />
            </div>

            <div className="field">
              <span className="field-label">پکیج</span>
              {loadError ? (
                <p className="form-error" role="alert">{loadError}</p>
              ) : packages === null ? (
                <p className="muted">در حال بررسی ظرفیت…</p>
              ) : packages.length === 0 ? (
                <p className="muted">فعلاً پکیجی تعریف نشده است.</p>
              ) : (
                <div className="dp-list" role="radiogroup" aria-label="پکیج daypass">
                  {packages.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={pkgId === p.id}
                      disabled={!p.available}
                      className={`dp-pkg${pkgId === p.id ? " on" : ""}`}
                      onClick={() => setPkgId(p.id)}
                    >
                      <span className="dp-name">{p.name}</span>
                      <span className="dp-meta">
                        ساعت {toPersianDigits(p.startHour)} تا {toPersianDigits(p.endHour)} ({toPersianDigits(p.hours)} ساعت) · {p.tiers.map((t) => t.nameFa).join(" + ")}
                      </span>
                      <span className="dp-price">{formatToman(p.price)}</span>
                      <span className={`dp-tag${p.available ? " ok" : ""}`}>{p.available ? "قابل رزرو" : p.message ?? "پر است"}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="row2">
              <label className="field">
                <span className="field-label">نام و نام خانوادگی</span>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" />
              </label>
              <label className="field">
                <span className="field-label">شماره موبایل</span>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" dir="ltr" className="ltr-input" placeholder="09123456789" />
              </label>
            </div>
            <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} style={{ position: "absolute", left: "-9999px", width: 1, height: 1, opacity: 0 }} />

            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-foot">
              <p className="muted">
                {selected ? <>مبلغ ثابت: <strong>{formatToman(selected.price)}</strong></> : "پس از انتخاب پکیج، مبلغ نمایش داده می‌شود."}
              </p>
              <button className="btn-primary" disabled={busy || !selected}>
                {busy ? "در حال ثبت…" : "ادامه و دریافت کد"}
                <span className="plus" aria-hidden="true">+</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function Summary({ pkg, date }: { pkg: Pkg; date: string }) {
  return (
    <dl className="dp-summary">
      <div><dt>پکیج</dt><dd>{pkg.name}</dd></div>
      <div><dt>دستگاه‌ها</dt><dd>{pkg.tiers.map((t) => t.nameFa).join(" + ")}</dd></div>
      <div><dt>تاریخ</dt><dd>{date}</dd></div>
      <div><dt>ساعت</dt><dd>{formatTimeRange(pkg.startHour, pkg.hours)}</dd></div>
      <div><dt>مبلغ</dt><dd>{formatToman(pkg.price)}</dd></div>
    </dl>
  );
}
