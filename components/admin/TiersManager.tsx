"use client";

// Admin screen "سیستم‌ها و قیمت‌ها": the kinds of bookable devices (PC, PS5, ...) with their name, price per
// hour, number of devices, specs and colour scheme. Everything the reserve page shows comes from here.
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { THEME_PRESETS, setTiers } from "@/lib/config";
import type { ThemePresetId, TierKind } from "@/lib/config";
import { formatToman, toPersianDigits } from "@/lib/format";
import { MAX_SPECS, THEME_PRESET_IDS, tierFromRow } from "@/lib/tiers";
import type { TierRow } from "@/lib/tiers";

type TierView = TierRow & { inUse: boolean };
type Spec = { label: string; value: string };

const KIND_LABEL: Record<TierKind, string> = { pc: "سیستم (کامپیوتر)", console: "کنسول" };

async function api(url: string, init?: RequestInit) {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  if (res.status === 401) window.location.href = "/admin/login";
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export default function TiersManager() {
  const [tiers, setList] = useState<TierView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<null | { tier?: TierView }>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await api("/api/admin/tiers");
    setLoading(false);
    if (!r.ok) return setError(r.data.error ?? "دریافت فهرست انجام نشد.");
    const list = (r.data.tiers ?? []) as TierView[];
    setError("");
    setList(list);
    // Keep the dashboard's own copy (reservation form, filters) in step with the change.
    if (list.length > 0) setTiers(list.map(tierFromRow));
  }, []);

  useEffect(() => {
    load().catch(() => setError("اتصال به سرور برقرار نشد."));
  }, [load]);

  async function toggle(t: TierView) {
    setError("");
    const r = await api(`/api/admin/tiers/${t.id}`, { method: "PATCH", body: JSON.stringify({ active: !t.active }) });
    if (!r.ok) setError(r.data.error ?? "تغییر انجام نشد.");
    await load();
  }

  async function remove(t: TierView) {
    if (!window.confirm(`«${t.nameFa}» حذف شود؟`)) return;
    setError("");
    const r = await api(`/api/admin/tiers/${t.id}`, { method: "DELETE" });
    if (!r.ok) setError(r.data.error ?? "حذف انجام نشد.");
    await load();
  }

  return (
    <section className="adm-content" aria-label="مدیریت سیستم‌ها و قیمت‌ها">
      <div className="adm-toolbar">
        <button className="adm-btn primary" onClick={() => setEditing({})}>+ نوع دستگاه جدید</button>
        <a className="adm-btn" href="/reserve" target="_blank" rel="noreferrer">مشاهده صفحه رزرو</a>
        <span className="adm-note-line">قیمت و تعداد دستگاه، فوراً در رزروهای جدید اعمال می‌شود؛ رزروهای قبلی با همان قیمت زمان رزرو باقی می‌مانند.</span>
      </div>
      {error && <p className="adm-error" role="alert">{error}</p>}

      <div className="adm-table-wrap">
        <table className="adm-table adm-content-table">
          <thead>
            <tr><th>نوع دستگاه</th><th>قیمت هر ساعت</th><th>تعداد دستگاه</th><th>وضعیت</th><th aria-label="عملیات" /></tr>
          </thead>
          <tbody>
            {tiers.map((t) => (
              <tr key={t.id} className={t.active ? "" : "dim"}>
                <td>
                  <strong>{t.nameFa}</strong>
                  <small>{[t.nameEn, KIND_LABEL[t.kind]].filter(Boolean).join(" · ")}</small>
                </td>
                <td>{formatToman(t.pricePerSeatHour)}</td>
                <td>{toPersianDigits(t.seats)} {t.unitFa}</td>
                <td>
                  <button className={`adm-btn${t.active ? "" : " danger"}`} onClick={() => toggle(t)} aria-pressed={t.active}>
                    {t.active ? "قابل رزرو" : "غیرفعال"}
                  </button>
                </td>
                <td className="adm-actions">
                  <button className="adm-btn" onClick={() => setEditing({ tier: t })}>ویرایش</button>
                  <button className="adm-btn danger" onClick={() => remove(t)} disabled={t.inUse} title={t.inUse ? "برای این نوع رزرو ثبت شده؛ آن را غیرفعال کنید." : undefined}>حذف</button>
                </td>
              </tr>
            ))}
            {!loading && tiers.length === 0 && <tr><td colSpan={5} className="adm-empty">هنوز نوع دستگاهی تعریف نشده است.</td></tr>}
            {loading && <tr><td colSpan={5} className="adm-empty">در حال بارگذاری…</td></tr>}
          </tbody>
        </table>
      </div>

      {editing && (
        <TierForm
          key={editing.tier?.id ?? "new"}
          tier={editing.tier}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
    </section>
  );
}

function TierForm({ tier, onClose, onSaved }: { tier?: TierView; onClose: () => void; onSaved: () => void }) {
  const editing = Boolean(tier);
  const [nameFa, setNameFa] = useState(tier?.nameFa ?? "");
  const [nameEn, setNameEn] = useState(tier?.nameEn ?? "");
  const [kind, setKind] = useState<TierKind>(tier?.kind ?? "pc");
  const [description, setDescription] = useState(tier?.description ?? "");
  const [price, setPrice] = useState(tier ? String(tier.pricePerSeatHour) : "");
  const [seats, setSeats] = useState(tier ? String(tier.seats) : "");
  const [preset, setPreset] = useState<ThemePresetId>(tier?.themePreset ?? "neon");
  const [specs, setSpecs] = useState<Spec[]>(tier?.specs.map(({ label, value }) => ({ label, value })) ?? [{ label: "", value: "" }]);
  const [active, setActive] = useState(tier?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);

  const setSpec = (i: number, patch: Partial<Spec>) => setSpecs((prev) => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const err = (field: string) => (error?.field === field ? <small className="adm-field-error" role="alert">{error.message}</small> : null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api(editing ? `/api/admin/tiers/${tier!.id}` : "/api/admin/tiers", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify({ nameFa, nameEn, kind, description, pricePerSeatHour: price, seats, themePreset: preset, specs, active }),
      });
      if (!r.ok) return setError({ field: r.data.field, message: r.data.error ?? "ذخیره انجام نشد." });
      onSaved();
    } catch {
      setError({ message: "اتصال به سرور برقرار نشد." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="adm-modal wide" onSubmit={submit} role="dialog" aria-modal="true" aria-label="نوع دستگاه">
        <div className="adm-modal-head">
          <h2>{editing ? "ویرایش" : "افزودن"} نوع دستگاه</h2>
          <button type="button" className="adm-x" onClick={onClose} aria-label="بستن">×</button>
        </div>

        <div className="adm-fields">
          <label>نام فارسی<input value={nameFa} onChange={(e) => setNameFa(e.target.value)} maxLength={60} required />{err("nameFa")}</label>
          <label>نام انگلیسی (اختیاری)<input dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} maxLength={40} />{err("nameEn")}</label>
          <label>نوع
            <select value={kind} onChange={(e) => setKind(e.target.value as TierKind)}>
              {(Object.keys(KIND_LABEL) as TierKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
            <small className="adm-hint">نوع، عبارت «سیستم» یا «کنسول» و تصویر صفحه‌ی رزرو را تعیین می‌کند.</small>
            {err("kind")}
          </label>
          <label>طرح رنگی صفحه‌ی رزرو
            <select value={preset} onChange={(e) => setPreset(e.target.value as ThemePresetId)}>
              {THEME_PRESET_IDS.map((id) => <option key={id} value={id}>{THEME_PRESETS[id].label}</option>)}
            </select>
            {err("themePreset")}
          </label>
          <label>قیمت هر ساعت برای هر دستگاه (تومان)
            <input dir="ltr" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="140000" required />
            <small className="adm-hint">فقط روی رزروهای جدید اثر می‌گذارد.</small>
            {err("pricePerSeatHour")}
          </label>
          <label>تعداد دستگاه‌ها (ظرفیت هم‌زمان)
            <input dir="ltr" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} placeholder="10" required />
            {err("seats")}
          </label>
          <label className="full">توضیح کوتاه (اختیاری)
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
            {err("description")}
          </label>
        </div>

        <div className="adm-field full">
          <span>مشخصات (هر ردیف: عنوان + مقدار)</span>
          {specs.map((s, i) => (
            <div className="adm-specrow" key={i}>
              <input value={s.label} onChange={(e) => setSpec(i, { label: e.target.value })} placeholder="مثلاً کارت گرافیک" maxLength={40} aria-label={`عنوان ردیف ${i + 1}`} />
              <input dir="ltr" value={s.value} onChange={(e) => setSpec(i, { value: e.target.value })} placeholder="مثلاً NVIDIA RTX 5060" maxLength={120} aria-label={`مقدار ردیف ${i + 1}`} />
              <button type="button" className="adm-btn danger" onClick={() => setSpecs((prev) => prev.filter((_, j) => j !== i))} aria-label="حذف ردیف">×</button>
            </div>
          ))}
          {specs.length < MAX_SPECS && (
            <button type="button" className="adm-btn" onClick={() => setSpecs((prev) => [...prev, { label: "", value: "" }])}>+ ردیف مشخصات</button>
          )}
          {err("specs")}
        </div>

        <label className="adm-check">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          قابل رزرو باشد (غیرفعال: از صفحه‌ی رزرو حذف می‌شود، رزروهای قبلی می‌مانند)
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
