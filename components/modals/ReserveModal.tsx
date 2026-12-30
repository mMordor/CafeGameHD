"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SITE, TIERS, getTier } from "@/lib/config";
import type { TierId } from "@/lib/config";
import { formatToman, normalizeDigits, toPersianDigits } from "@/lib/format";
import { useModalA11y } from "@/lib/hooks";
import { quote } from "@/lib/pricing";
import { businessNow } from "@/lib/time";
import DateStrip from "../DateStrip";

type Occupancy = { hour: number; occupied: number };

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k${Date.now()}${Math.random().toString(36).slice(2)}`;

const RESEND_SECONDS = 90;

// Booking flow (no online payment):
//  1) details + quantity → the server creates a "pending" reservation (capacity held) and texts a code
//  2) the customer enters the code → the reservation becomes "confirmed"
//  3) the booking code is shown; the cafe phones the customer within a few hours.
// Without a successful verification the pending reservation expires on the server.
export default function ReserveModal({ initialTier, onClose }: { initialTier: TierId; onClose: () => void }) {
  const now = useMemo(() => businessNow(), []);
  const [tierId, setTierId] = useState<TierId>(initialTier);
  const [date, setDate] = useState(now.date);
  const [start, setStart] = useState(Math.max(SITE.openHour, Math.min(now.hour + 1, SITE.closeHour - 1)));
  const [hours, setHours] = useState(1);
  const [count, setCount] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [occupancy, setOccupancy] = useState<Occupancy[]>([]);
  const [availability, setAvailability] = useState<"loading" | "ok" | "error">("loading");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState<"form" | "otp" | "done">("form");
  const [serial, setSerial] = useState(""); // booking code returned by the server
  const [holdMinutes, setHoldMinutes] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [otpError, setOtpError] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const keyRef = useRef(newKey());
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y(dialogRef, onClose);

  const tier = getTier(tierId);
  const isToday = date === now.date;

  const startOptions = useMemo(() => {
    const out: number[] = [];
    for (let h = SITE.openHour; h < SITE.closeHour; h++) if (!isToday || h > now.hour) out.push(h);
    return out;
  }, [isToday, now.hour]);
  const effStart = startOptions.includes(start) ? start : startOptions[0] ?? null;
  const maxLen = effStart === null ? 0 : Math.min(SITE.maxHours, SITE.closeHour - effStart);
  const effHours = Math.max(1, Math.min(hours, maxLen || 1));

  // Availability = per-hour occupancy of the chosen date + tier; the server re-validates on submit.
  // Capacity itself is NOT fetched state: it always comes from the selected tier's config
  // (the same source the server enforces), so switching tiers updates it instantly.
  useEffect(() => {
    const ctrl = new AbortController();
    setAvailability("loading");
    fetch(`/api/reservations?date=${date}&tier=${tierId}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("bad status"))))
      .then((d) => {
        setOccupancy((d.occupancy ?? []) as Occupancy[]);
        setAvailability("ok");
      })
      .catch((e) => {
        if ((e as Error).name === "AbortError") return;
        setOccupancy([]);
        setAvailability("error");
      });
    return () => ctrl.abort();
  }, [date, tierId, reload]);

  // Worst hour of the selected window decides how many units can be booked.
  const occupiedPeak = useMemo(() => {
    if (effStart === null) return tier.seats;
    const occ = new Map(occupancy.map((o) => [o.hour, o.occupied]));
    let peak = 0;
    for (let h = effStart; h < effStart + effHours; h++) peak = Math.max(peak, occ.get(h) ?? 0);
    return peak;
  }, [occupancy, effStart, effHours, tier]);
  const free = Math.max(0, tier.seats - occupiedPeak);
  const effCount = Math.max(1, Math.min(count, Math.max(1, free)));
  const price = free > 0 ? quote(tierId, effCount, effHours) : null;

  // Resend cooldown ticker.
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const changeTier = (id: TierId) => {
    if (id === tierId) return;
    setTierId(id);
    setCount(1);
    // Drop the previous tier's occupancy immediately; the fetch effect refills it and shows the
    // loading hint meanwhile — never stale numbers from another tier.
    setOccupancy([]);
    setAvailability("loading");
  };

  function validateForm(): string {
    if (effStart === null) return "برای این تاریخ ساعت قابل رزروی باقی نمانده است. تاریخ دیگری انتخاب کنید.";
    if (free <= 0) return `ظرفیت ${tier.unitPluralFa} برای این زمان تکمیل است. ساعت دیگری انتخاب کنید.`;
    if (name.trim().length < 2) return "نام و نام خانوادگی را وارد کنید.";
    const p = normalizeDigits(phone).replace(/[\s\-()]/g, "").replace(/^\+98/, "0").replace(/^0098/, "0").replace(/^98/, "0").replace(/^9(\d{9})$/, "0$1");
    if (!/^09\d{9}$/.test(p)) return "شماره موبایل معتبر وارد کنید (مثل ۰۹۱۲۳۴۵۶۷۸۹).";
    return "";
  }

  // Step 1 → 2: create the pending reservation; the server texts the code to the entered phone.
  async function submitForm(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setError("");
    const problem = validateForm();
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": keyRef.current },
        body: JSON.stringify({
          tier: tierId,
          seatCount: effCount,
          date,
          startHour: effStart,
          hours: effHours,
          name,
          phone,
          note,
          website,
          expectedTotal: price?.total, // the server recomputes and rejects a mismatch; it never trusts this value
        }),
      });
      const data = await res.json().catch(() => ({}));
      if ((res.status === 201 || res.status === 200) && data.reservation?.serial) {
        setSerial(String(data.reservation.serial));
        const verifyBy = data.reservation.verifyBy ? Date.parse(data.reservation.verifyBy) : NaN;
        setHoldMinutes(Number.isFinite(verifyBy) ? Math.max(1, Math.ceil((verifyBy - Date.now()) / 60_000)) : null);
        setStep("otp");
        setOtpError("");
        setCode("");
        setResendIn(RESEND_SECONDS);
        return;
      }
      keyRef.current = newKey(); // a failed attempt must not be replayed with the same key
      if (res.status === 409 || res.status === 400) setReload((n) => n + 1); // capacity/price may have changed
      setError(data.error ?? "ثبت رزرو انجام نشد. دوباره تلاش کنید.");
    } catch {
      keyRef.current = newKey();
      setError("اتصال به سرور برقرار نشد. اینترنت خود را بررسی کنید.");
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    if (busy || resendIn > 0) return;
    setBusy(true);
    setOtpError("");
    try {
      const res = await fetch("/api/reservations/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, serial }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 410) return backToFormExpired(data.error);
      if (!res.ok) return setOtpError(data.error ?? "ارسال کد انجام نشد.");
      setCode("");
      setResendIn(RESEND_SECONDS);
    } catch {
      setOtpError("ارسال کد انجام نشد. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }

  // The pending reservation is gone (deadline passed or too many wrong codes): start over.
  function backToFormExpired(message?: string) {
    keyRef.current = newKey();
    setSerial("");
    setStep("form");
    setReload((n) => n + 1);
    setError(message ?? "مهلت تأیید رزرو تمام شد. لطفاً دوباره رزرو کنید.");
  }

  // Step 2 → 3: verify the code; on success the reservation is confirmed and the booking code is shown.
  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setOtpError("");
    if (normalizeDigits(code).replace(/\D/g, "").length < 3) return setOtpError("کد پیامک‌شده را وارد کنید.");
    setBusy(true);
    try {
      const res = await fetch("/api/reservations/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, serial, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.reservation?.serial) {
        setSerial(String(data.reservation.serial));
        setStep("done");
        setReload((n) => n + 1);
        return;
      }
      if (res.status === 410) return backToFormExpired(data.error);
      setOtpError(data.error ?? "تأیید انجام نشد. دوباره تلاش کنید.");
    } catch {
      setOtpError("اتصال به سرور برقرار نشد. اینترنت خود را بررسی کنید.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reserve-title" ref={dialogRef}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="بستن">
          ×
        </button>

        {step === "done" ? (
          <section className="result-card modal-result" aria-live="polite">
            <p className="result-badge ok">رزرو ثبت شد</p>
            <h2 id="reserve-title">رزرو شما تأیید شد</h2>
            <p className="result-serial ltr" aria-label={`کد رزرو ${toPersianDigits(serial)}`}>
              {toPersianDigits(serial)}
            </p>
            <p className="result-body">
              تا چند ساعت دیگر از سمت کافه گیم با شما تماس گرفته می‌شود. لطفاً این کد رزرو را برای دریافت {tier.unitFa} نزد
              خود نگه دارید.
            </p>
            <div className="result-actions">
              <button type="button" className="btn-primary" onClick={onClose}>
                بستن
              </button>
            </div>
          </section>
        ) : step === "otp" ? (
          <form onSubmit={verifyCode} noValidate>
            <h2 id="reserve-title">تأیید شماره موبایل</h2>
            <p className="otp-lead">
              کد تأیید به شماره <strong className="ltr">{phone}</strong> پیامک شد. برای نهایی شدن رزرو، کد را وارد کنید.
              {holdMinutes !== null && <> رزرو شما تا {toPersianDigits(holdMinutes)} دقیقهٔ دیگر برای تأیید نگه داشته می‌شود.</>}
            </p>
            <label className="field">
              <span className="field-label">کد تأیید</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                className="ltr-input otp-code"
                maxLength={10}
                placeholder="کد پیامکی"
                autoFocus
              />
            </label>
            {otpError && <p className="form-error" role="alert">{otpError}</p>}
            <div className="otp-actions">
              <button type="button" className="otp-link" onClick={() => setStep("form")} disabled={busy}>
                تغییر شماره / ویرایش رزرو
              </button>
              <button type="button" className="otp-link" onClick={resendCode} disabled={busy || resendIn > 0}>
                {resendIn > 0 ? `ارسال مجدد کد (${toPersianDigits(resendIn)} ثانیه)` : "ارسال مجدد کد"}
              </button>
            </div>
            <div className="modal-foot">
              <p className="muted">
                با تأیید شماره، رزرو نهایی می‌شود و کد رزرو به شما نمایش داده می‌شود. پرداخت آنلاین وجود ندارد.
              </p>
              <button className="btn-primary" disabled={busy}>
                {busy ? "در حال بررسی…" : "تأیید و ثبت نهایی رزرو"}
                <span className="plus" aria-hidden="true">+</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={submitForm} noValidate>
            <h2 id="reserve-title">رزرو {tier.unitFa}</h2>

            <div className="seg" role="radiogroup" aria-label="نوع سیستم یا کنسول">
              {TIERS.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={tierId === t.id} className={tierId === t.id ? "on" : ""} onClick={() => changeTier(t.id)}>
                  <span><span className="ltr">{t.nameEn}</span> ({t.nameFa})</span>
                  <small>{formatToman(t.pricePerSeatHour)} / ساعت برای هر {t.unitFa}</small>
                </button>
              ))}
            </div>

            <div className="field">
              <span className="field-label">تاریخ</span>
              <DateStrip value={date} onChange={setDate} from={now.date} days={SITE.onlineWindowDays} />
            </div>

            <div className="row2">
              <label className="field">
                <span className="field-label">ساعت شروع</span>
                <select value={effStart ?? ""} onChange={(e) => setStart(Number(e.target.value))} disabled={effStart === null}>
                  {effStart === null && <option value="">ساعتی باقی نمانده</option>}
                  {startOptions.map((h) => (
                    <option key={h} value={h}>{toPersianDigits(String(h).padStart(2, "0"))}:۰۰</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">مدت (ساعت)</span>
                <select value={effHours} onChange={(e) => setHours(Number(e.target.value))} disabled={effStart === null}>
                  {Array.from({ length: Math.max(maxLen, 1) }, (_, i) => i + 1).map((h) => (
                    <option key={h} value={h}>{toPersianDigits(h)}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="field">
              <span className="field-label">
                تعداد {tier.unitFa} (ظرفیت {toPersianDigits(tier.seats)}، آزاد برای این زمان:{" "}
                {availability === "loading" ? "در حال بررسی…" : toPersianDigits(free)})
              </span>
              {availability === "loading" && <p className="hint">در حال بررسی ظرفیت آزاد…</p>}
              {availability === "error" && <p className="hint warn">وضعیت ظرفیت دریافت نشد. می‌توانید ادامه دهید؛ در زمان ثبت دوباره بررسی می‌شود.</p>}
              <div className="qty" role="group" aria-label={`تعداد ${tier.unitFa}`}>
                <button type="button" onClick={() => setCount((n) => Math.max(1, n - 1))} disabled={effCount <= 1 || free <= 0} aria-label="کاهش">
                  −
                </button>
                <strong>{toPersianDigits(free > 0 ? effCount : 0)}</strong>
                <span>{tier.unitFa}</span>
                <button type="button" onClick={() => setCount((n) => Math.min(free, n + 1))} disabled={effCount >= free || free <= 0} aria-label="افزایش">
                  +
                </button>
              </div>
            </div>

            <div className="price-box" aria-live="polite">
              {price ? (
                <>
                  <span>
                    {formatToman(price.pricePerSeat)} × {toPersianDigits(price.seatCount)} {tier.unitFa} × {toPersianDigits(price.hours)} ساعت
                  </span>
                  <strong>{formatToman(price.total)}</strong>
                </>
              ) : (
                <span>برای این زمان ظرفیت آزادی باقی نمانده است.</span>
              )}
            </div>

            <div className="row2">
              <label className="field">
                <span className="field-label">نام و نام خانوادگی</span>
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} />
              </label>
              <label className="field">
                <span className="field-label">شماره موبایل</span>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" className="ltr-input" placeholder="۰۹۱۲۳۴۵۶۷۸۹" />
              </label>
            </div>
            <label className="field">
              <span className="field-label">توضیحات (اختیاری)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
            </label>

            <div className="hp" aria-hidden="true">
              <label>
                وب‌سایت
                <input tabIndex={-1} autoComplete="off" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </label>
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <div className="modal-foot">
              <p className="muted">پس از ثبت، یک کد تأیید به شماره شما پیامک می‌شود. با وارد کردن آن رزرو نهایی می‌شود؛ پرداخت آنلاین وجود ندارد.</p>
              <button className="btn-primary" disabled={busy}>
                {busy ? "در حال ثبت رزرو…" : "ثبت رزرو و دریافت کد"}
                <span className="plus" aria-hidden="true">+</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
