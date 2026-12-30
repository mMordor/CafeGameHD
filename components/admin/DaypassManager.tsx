"use client";

// Admin tab «Daypass»: the packages customers can buy. A package = name + hours window (e.g. 14 to 19) + the device
// types it holds (one device of EACH is reserved) + ONE fixed price.
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { SITE, allTiers, getTier } from "@/lib/config";
import { formatToman, toPersianDigits } from "@/lib/format";
import type { DaypassPackage } from "@/lib/daypass";

async function api(url: string, init?: RequestInit) {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  if (res.status === 401) window.location.href = "/admin/login";
  return { ok: res.ok, data: await res.json().catch(() => ({})) };
}
const tierName = (id: string) => {
  try {
    return getTier(id).nameFa;
  } catch {
    return id;
  }
};

export default function DaypassManager() {
  const [packages, setPackages] = useState<DaypassPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<null | { pkg?: DaypassPackage }>(null);

  const load = useCallback(async () => {
    const r = await api("/api/admin/daypass-packages");
    setLoading(false);
    if (!r.ok) return setError(r.data.error ?? "دریافت فهرست انجام نشد.");
    setError("");
    setPackages(r.data.packages ?? []);
  }, []);
  useEffect(() => {
    load().catch(() => setError("اتصال به سرور برقرار نشد."));
  }, [load]);

  async function toggle(p: DaypassPackage) {
    const r = await api(`/api/admin/daypass-packages/${p.id}`, { method: "PATCH", body: JSON.stringify({ active: !p.active }) });
    if (!r.ok) setError(r.data.error ?? "تغییر انجام نشد.");
    await load();
  }
  async function remove(p: DaypassPackage) {
    if (!window.confirm(`پکیج «${p.name}» حذف شود؟ رزروهای قبلی با همان نام و قیمت می‌مانند.`)) return;
    const r = await api(`/api/admin/daypass-packages/${p.id}`, { method: "DELETE" });
    if (!r.ok) setError(r.data.error ?? "حذف انجام نشد.");
    await load();
  }

  return (
    <section className="adm-content" aria-label="مدیریت daypass">
      <div className="adm-toolbar">
        <button className="adm-btn primary" onClick={() => setEditing({})}>+ پکیج جدید</button>
        <span className="adm-note-line">
          مشتری تاریخ را انتخاب می‌کند؛ اگر بازه‌ی پکیج روی همه‌ی دستگاه‌های آن آزاد باشد، با پرداخت مبلغ ثابت، از هر نوع یک دستگاه برایش نگه داشته می‌شود.
        </span>
      </div>
      {error && <p className="adm-error" role="alert">{error}</p>}
      <div className="adm-table-wrap">
        <table className="adm-table adm-content-table">
          <thead>
            <tr><th>پکیج</th><th>ساعت</th><th>دستگاه‌ها</th><th>قیمت ثابت</th><th>وضعیت</th><th aria-label="عملیات" /></tr>
          </thead>
          <tbody>
            {packages.map((p) => (
              <tr key={p.id} className={p.active ? "" : "dim"}>
                <td><strong>{p.name}</strong></td>
                <td>{toPersianDigits(p.startHour)} تا {toPersianDigits(p.endHour)} ({toPersianDigits(p.endHour - p.startHour)} ساعت)</td>
                <td>{p.tierIds.map(tierName).join(" + ")}</td>
                <td>{formatToman(p.price)}</td>
                <td>
                  <button className={`adm-btn${p.active ? "" : " danger"}`} onClick={() => toggle(p)} aria-pressed={p.active}>
                    {p.active ? "قابل خرید" : "غیرفعال"}
                  </button>
                </td>
                <td className="adm-actions">
                  <button className="adm-btn" onClick={() => setEditing({ pkg: p })}>ویرایش</button>
                  <button className="adm-btn danger" onClick={() => remove(p)}>حذف</button>
                </td>
              </tr>
            ))}
            {!loading && packages.length === 0 && <tr><td colSpan={6} className="adm-empty">هنوز پکیجی تعریف نشده است.</td></tr>}
            {loading && <tr><td colSpan={6} className="adm-empty">در حال بارگذاری…</td></tr>}
          </tbody>
        </table>
      </div>
      {editing && <PackageForm key={editing.pkg?.id ?? "new"} pkg={editing.pkg} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} />}
    </section>
  );
}

function PackageForm({ pkg, onClose, onSaved }: { pkg?: DaypassPackage; onClose: () => void; onSaved: () => void }) {
  const editing = Boolean(pkg);
  const hours = Array.from({ length: SITE.closeHour - SITE.openHour + 1 }, (_, i) => SITE.openHour + i);
  const [name, setName] = useState(pkg?.name ?? "");
  const [startHour, setStartHour] = useState(pkg?.startHour ?? SITE.openHour);
  const [endHour, setEndHour] = useState(pkg?.endHour ?? Math.min(SITE.openHour + 4, SITE.closeHour));
  const [price, setPrice] = useState(pkg ? String(pkg.price) : "");
  const [tierIds, setTierIds] = useState<string[]>(pkg?.tierIds ?? []);
  const [active, setActive] = useState(pkg?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const err = (field: string) => (error?.field === field ? <small className="adm-field-error" role="alert">{error.message}</small> : null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api(editing ? `/api/admin/daypass-packages/${pkg!.id}` : "/api/admin/daypass-packages", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify({ name, startHour, endHour, price, tierIds, active }),
      });
      if (!r.ok) return setError({ field: r.data.field, message: r.data.error ?? "ذخیره انجام نشد." });
      onSaved();
    } catch {
      setError({ message: "اتصال به سرور برقرار نشد." });
    } finally {
      setBusy(false);
    }
  }

  const hourLabel = (h: number) => `${toPersianDigits(String(h).padStart(2, "0"))}:۰۰`;
  return (
    <div className="adm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="adm-modal wide" onSubmit={submit} role="dialog" aria-modal="true" aria-label="پکیج daypass">
        <div className="adm-modal-head">
          <h2>{editing ? "ویرایش" : "افزودن"} پکیج daypass</h2>
          <button type="button" className="adm-x" onClick={onClose} aria-label="بستن">×</button>
        </div>
        <div className="adm-fields">
          <label className="full">نام پکیج<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required placeholder="مثلاً پکیج daypass" />{err("name")}</label>
          <label>از ساعت<select value={startHour} onChange={(e) => setStartHour(Number(e.target.value))}>{hours.slice(0, -1).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select>{err("startHour")}</label>
          <label>تا ساعت<select value={endHour} onChange={(e) => setEndHour(Number(e.target.value))}>{hours.slice(1).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select>{err("endHour")}</label>
          <label className="full">قیمت ثابت (تومان)
            <input dir="ltr" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="550000" required />
            <small className="adm-hint">یک مبلغ کلی برای کل پکیج؛ در تعداد دستگاه یا ساعت ضرب نمی‌شود.</small>
            {err("price")}
          </label>
        </div>
        <div className="adm-field full">
          <span>دستگاه‌های پکیج (از هر نوع انتخاب‌شده یک دستگاه رزرو می‌شود)</span>
          <div className="adm-checks">
            {allTiers().filter((t) => t.active).map((t) => (
              <label key={t.id} className="adm-check">
                <input type="checkbox" checked={tierIds.includes(t.id)} onChange={(e) => setTierIds((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((x) => x !== t.id)))} />
                {t.nameFa}
              </label>
            ))}
          </div>
          {err("tierIds")}
        </div>
        <label className="adm-check">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          قابل خرید باشد
        </label>
        {error && !error.field && <p className="adm-error" role="alert">{error.message}</p>}
        <div className="adm-modal-foot">
          <span />
          <div>
            <button type="button" className="adm-btn" onClick={onClose}>انصراف</button>{" "}
            <button className="adm-btn primary" disabled={busy}>{busy ? "در حال ذخیره…" : editing ? "ذخیره تغییرات" : "افزودن"}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
