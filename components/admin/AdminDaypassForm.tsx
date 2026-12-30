"use client";

// Staff form for a DAYPASS taken by phone / at the desk (create) or its details (edit: date, name, phone, note;
// the package, its window and its price are fixed once booked). The package list shows which ones are free on the
// chosen date (checked on every device type of the package).
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Reservation } from "@/lib/domain/reservation";
import { formatTimeRange, formatToman, normalizeDigits, toPersianDigits } from "@/lib/format";
import { businessNow } from "@/lib/time";

type Pkg = { id: string; name: string; startHour: number; endHour: number; hours: number; price: number; tiers: { id: string; nameFa: string }[]; available: boolean; message: string | null };

export default function AdminDaypassForm({
  initial, defaultDate, onClose, onSaved, onUnauthorized,
}: { initial?: Reservation; defaultDate: string; onClose: () => void; onSaved: () => void; onUnauthorized: () => void }) {
  const editing = Boolean(initial);
  const [date, setDate] = useState(initial?.date ?? (defaultDate < businessNow().date ? businessNow().date : defaultDate));
  const [name, setName] = useState(initial?.name ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [paid, setPaid] = useState(true);
  const [pkgs, setPkgs] = useState<Pkg[] | null>(null);
  const [pkgId, setPkgId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (editing) return;
    const ctrl = new AbortController();
    setPkgs(null);
    fetch(`/api/daypass?date=${date}&staff=1`, { signal: ctrl.signal })
      .then((r) => {
        if (r.status === 401) return onUnauthorized();
        return r.json().then((d) => (r.ok ? setPkgs(d.packages as Pkg[]) : setError(d.error ?? "دریافت پکیج‌ها انجام نشد.")));
      })
      .catch((e) => e.name !== "AbortError" && setError("اتصال به سرور برقرار نشد."));
    return () => ctrl.abort();
  }, [date, editing, onUnauthorized]);

  useEffect(() => {
    if (pkgs && pkgId && !pkgs.some((p) => p.id === pkgId && p.available)) setPkgId("");
  }, [pkgs, pkgId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (!editing && !pkgId) return setError("یک پکیج قابل رزرو را انتخاب کنید.");
    setBusy(true);
    try {
      const body = editing
        ? { kind: "daypass", date, name, phone: normalizeDigits(phone), note }
        : { kind: "daypass", packageId: pkgId, date, name, phone: normalizeDigits(phone), note, paid };
      const res = await fetch(editing ? `/api/admin/reservations/${initial!.id}` : "/api/admin/reservations", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) return onUnauthorized();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "ذخیره انجام نشد.");
      onSaved();
    } catch {
      setError("اتصال به سرور برقرار نشد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="adm-modal wide" onSubmit={submit} role="dialog" aria-modal="true" aria-label="daypass">
        <div className="adm-modal-head">
          <h2>{editing ? "ویرایش daypass" : "ثبت daypass تلفنی"}</h2>
          <button type="button" className="adm-x" onClick={onClose} aria-label="بستن">×</button>
        </div>

        <div className="adm-fields">
          <label>تاریخ<input type="date" value={date} onChange={(e) => setDate(e.target.value || defaultDate)} required dir="ltr" /></label>
          <label>نام مشتری<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
          <label>شماره موبایل (اختیاری)<input dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09123456789" /></label>
          <label>توضیحات (اختیاری)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></label>
        </div>

        {editing ? (
          <p className="adm-note-line">
            {initial!.packageName || "Daypass"} · {formatTimeRange(initial!.startHour, initial!.hours)} · {formatToman(initial!.total)} — پکیج، ساعت و مبلغ بعد از ثبت تغییر نمی‌کند.
          </p>
        ) : (
          <div className="adm-field full">
            <span>پکیج</span>
            {pkgs === null ? <small className="adm-hint">در حال بررسی ظرفیت…</small> : pkgs.length === 0 ? (
              <small className="adm-hint">پکیج فعالی تعریف نشده است (تب «Daypass»).</small>
            ) : (
              <div className="adm-pkgs" role="radiogroup" aria-label="پکیج">
                {pkgs.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-checked={pkgId === p.id} className={`adm-pkg${pkgId === p.id ? " on" : ""}`} disabled={!p.available} onClick={() => setPkgId(p.id)}>
                    <strong>{p.name} — {formatToman(p.price)}</strong>
                    <small>
                      ساعت {toPersianDigits(p.startHour)} تا {toPersianDigits(p.endHour)} · {p.tiers.map((t) => t.nameFa).join(" + ")} · {p.available ? "قابل رزرو" : p.message ?? "پر است"}
                    </small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {!editing && (
          <label className="adm-check">
            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
            مبلغ دریافت شد (رزرو بلافاصله تأیید می‌شود). اگر نه، رزرو «در انتظار پرداخت» می‌ماند و دستگاه‌ها تا ثبت پرداخت یا لغو نگه داشته می‌شوند.
          </label>
        )}

        {error && <p className="adm-error" role="alert">{error}</p>}
        <div className="adm-modal-foot">
          <span />
          <div>
            <button type="button" className="adm-btn" onClick={onClose}>انصراف</button>{" "}
            <button className="adm-btn primary" disabled={busy}>{busy ? "در حال ذخیره…" : editing ? "ذخیره تغییرات" : "ثبت daypass"}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
