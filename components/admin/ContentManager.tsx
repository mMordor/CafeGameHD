"use client";

// Admin screen for the /gamenet page: one tab per content block (slider, news, games, events,
// videos). The list and the form are generated from the same definitions the server validates
// with (lib/gamenet/resources.ts), so a new field there appears here without extra UI code.
import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { RESOURCES, RESOURCE_NAMES } from "@/lib/gamenet/resources";
import type { FieldSpec, ResourceName } from "@/lib/gamenet/resources";
import { formatDateTimeFa } from "@/lib/gamenet/format";
import { formatNumber, formatToman, toPersianDigits } from "@/lib/format";
import MediaField from "./MediaField";
import type { ContentRecord } from "@/lib/storage/types";

const TITLES: Record<ResourceName, { tab: string; add: string; empty: string }> = {
  slides: { tab: "اسلایدر", add: "+ اسلاید جدید", empty: "هنوز اسلایدی ثبت نشده است." },
  news: { tab: "اخبار و اطلاعیه‌ها", add: "+ خبر جدید", empty: "هنوز خبری ثبت نشده است." },
  games: { tab: "بازی‌ها", add: "+ بازی جدید", empty: "هنوز بازی‌ای ثبت نشده است." },
  events: { tab: "مسابقات و رویدادها", add: "+ رویداد جدید", empty: "هنوز رویدادی ثبت نشده است." },
  videos: { tab: "گالری ویدیو", add: "+ ویدیوی جدید", empty: "هنوز ویدیویی ثبت نشده است." },
  menu: { tab: "منوی کافه", add: "+ محصول جدید", empty: "هنوز محصولی در منو ثبت نشده است." },
};

// Persian names for enum values (colors, event statuses, video categories).
const ENUM_LABELS: Record<string, string> = {
  cyan: "فیروزه‌ای", fuchsia: "سرخابی", amber: "کهربایی", rose: "صورتی", emerald: "زمردی", violet: "بنفش",
  open: "ثبت‌نام فعال", almost_full: "تکمیل ظرفیت نزدیک", full: "ظرفیت تکمیل", closed: "ثبت‌نام بسته", finished: "پایان‌یافته",
  gamenet: "گیم‌نت", cafe: "کافه و بار",
  cold: "نوشیدنی سرد", hot: "نوشیدنی گرم", food: "غذا و تنقلات",
  site: "ثبت‌نام در خود سایت (با تأیید پیامکی)", link: "ارجاع به یک لینک (مثلاً فرم بیرونی)",
};

const REG_STATUS: Record<string, string> = {
  pending: "در انتظار تأیید پیامک", confirmed: "تأیید شده", cancelled: "لغو شده", expired: "منقضی",
};

const HINTS: Record<string, string> = {
  videoUrl: "ویدیو؛ به‌صورت خودکار، بی‌صدا و تکرارشونده پخش می‌شود و بازدیدکننده نمی‌تواند آن را متوقف کند یا کنترلی ببیند. لینک یوتیوب، لینک فایل mp4/webm یا آپلود (بهتر است کمتر از ۱۰ مگابایت).",
  imageUrl: "تصویر؛ تا شروع ویدیو دیده می‌شود، یا اگر ویدیو ندارد خودِ نمایش است (مسیر داخلی مثل /images/about/1big.jpg، آدرس https:// یا آپلود).",
  posterUrl: "اختیاری: فقط تا لحظه‌ی شروع ویدیو دیده می‌شود (یا اگر اسلاید ویدیو ندارد، خودِ پس‌زمینه است).",
  price: "فقط عدد، به تومان؛ مثلاً 180000",
  thumbnailUrl: "مسیر داخلی یا آدرس https:// (خالی = بدون کاور)",
  buttonLink: "مثلاً /reserve یا #tournaments (برای «ارجاع به لینک» الزامی است)",
  capacityFilled: "فقط ثبت‌نام‌های حضوری/تلفنی که خودتان وارد می‌کنید. ثبت‌نام‌های سایت جداگانه شمرده و خودکار اضافه می‌شوند.",
  registration: "«ثبت‌نام در خود سایت»: بازدیدکننده نام و موبایل می‌دهد و با کد پیامکی تأیید می‌کند؛ ظرفیت خودکار پر می‌شود.",
  linkUrl: "مثلاً /cafe یا https://...",
  sourceUrl: "لینک آپارات (aparat.com/v/...)، لینک یوتیوب، کد iframe یا آدرس فایل mp4/webm (https)",
  prizePool: "فقط عدد، به تومان؛ مثلاً 35000000",
  duration: "مثلاً 02:45",
  publishedAt: "خالی = همین الان",
};

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function rowSummary(resource: ResourceName, r: ContentRecord): { title: string; sub: string; img?: string } {
  switch (resource) {
    case "slides":
      return { title: str(r.title), sub: str(r.badge), img: str(r.posterUrl) };
    case "news":
      return { title: str(r.title), sub: `${str(r.category)} · ${formatDateTimeFa(str(r.publishedAt))}` };
    case "games":
      return { title: str(r.title), sub: str(r.category), img: str(r.imageUrl) };
    case "events": {
      const cap = r.capacityTotal ? ` · ظرفیت ${toPersianDigits(str(r.spotsTaken))} از ${toPersianDigits(str(r.capacityTotal))}` : "";
      return { title: str(r.title), sub: `${ENUM_LABELS[str(r.status)] ?? str(r.status)} · ${formatDateTimeFa(str(r.startAt), true)}${cap}` };
    }
    case "menu":
      return { title: str(r.name), sub: `${ENUM_LABELS[str(r.category)] ?? ""} · ${formatToman(Number(r.price) || 0)}` };
    case "videos":
      return {
        title: str(r.title),
        sub: `${ENUM_LABELS[str(r.category)] ?? ""} · ${str(r.provider)} · ${formatNumber(Number(r.views) || 0)} بازدید`,
        img: str(r.thumbnailUrl),
      };
  }
}

// ----- date helpers: <input type="datetime-local"> <-> ISO (the admin's browser time zone) -----
const pad = (n: number) => String(n).padStart(2, "0");
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInput(v: string): string {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

type ApiResult = { ok: boolean; status: number; data: any };
async function api(url: string, init?: RequestInit): Promise<ApiResult> {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  if (res.status === 401) window.location.href = "/admin/login";
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// ============================================================================================

export default function ContentManager() {
  const [resource, setResource] = useState<ResourceName>("slides");
  const [items, setItems] = useState<ContentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<null | { item?: ContentRecord }>(null);
  const [reload, setReload] = useState(0);
  const [regsFor, setRegsFor] = useState<ContentRecord | null>(null);
  const def = RESOURCES[resource];

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setItems([]);
    api(`/api/admin/gamenet/${resource}`)
      .then((r) => {
        if (cancelled) return;
        if (r.ok) {
          setItems(r.data.items ?? []);
          setError("");
        } else setError(r.data.error ?? "دریافت فهرست انجام نشد.");
      })
      .catch(() => !cancelled && setError("اتصال به سرور برقرار نشد."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [resource, reload]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);

  async function run(url: string, init: RequestInit) {
    setError("");
    const r = await api(url, init);
    if (!r.ok) setError(r.data.error ?? "عملیات انجام نشد.");
    return r;
  }

  const [notice, setNotice] = useState("");
  const prune = async () => {
    if (!window.confirm("آپلودهای نیمه‌کاره و فایل‌های آپلودشده‌ای که در هیچ اسلاید، بازی، ویدیو و... استفاده نشده‌اند حذف شوند؟")) return;
    setError("");
    const r = await api("/api/admin/media/prune", { method: "POST" });
    if (!r.ok) return setError(r.data.error ?? "پاک‌سازی انجام نشد.");
    setNotice(`${toPersianDigits(r.data.removed)} فایل حذف شد (${formatNumber(Math.round((r.data.bytes ?? 0) / 1024 / 1024))} مگابایت). فایل‌های باقی‌مانده: ${toPersianDigits(r.data.remaining?.files ?? 0)}.`);
  };

  const toggle = async (it: ContentRecord) => {
    await run(`/api/admin/gamenet/${resource}/${it.id}`, { method: "PATCH", body: JSON.stringify({ isActive: !it.isActive }) });
    refresh();
  };

  const remove = async (it: ContentRecord) => {
    const name = rowSummary(resource, it).title;
    if (!window.confirm(`«${name}» برای همیشه حذف شود؟ برای حذف موقت از صفحه، به‌جای آن «مخفی کردن» را بزنید.`)) return;
    await run(`/api/admin/gamenet/${resource}/${it.id}`, { method: "DELETE" });
    refresh();
  };

  const move = async (index: number, dir: -1 | 1) => {
    const j = index + dir;
    if (j < 0 || j >= items.length) return;
    const ids = items.map((i) => i.id);
    [ids[index], ids[j]] = [ids[j], ids[index]];
    const r = await run(`/api/admin/gamenet/${resource}/reorder`, { method: "PUT", body: JSON.stringify({ ids }) });
    if (r.ok) setItems(r.data.items ?? items);
    else if (r.status === 409) refresh();
  };

  return (
    <section className="adm-content" aria-label="مدیریت محتوای صفحه گیم‌نت">
      <div className="adm-tabs" role="tablist">
        {RESOURCE_NAMES.map((n) => (
          <button key={n} role="tab" aria-selected={resource === n} className={`adm-tab${resource === n ? " on" : ""}`} onClick={() => setResource(n)}>
            {TITLES[n].tab}
          </button>
        ))}
      </div>

      <div className="adm-toolbar">
        <button className="adm-btn primary" onClick={() => setEditing({})}>{TITLES[resource].add}</button>
        <a className="adm-btn" href={resource === "menu" ? "/cafe" : "/gamenet"} target="_blank" rel="noreferrer">
          {resource === "menu" ? "مشاهده منوی کافه" : "مشاهده صفحه گیم‌نت"}
        </a>
        <button className="adm-btn" onClick={prune} title="حذف آپلودهای نیمه‌کاره و فایل‌هایی که هیچ بخشی از آن‌ها استفاده نمی‌کند">پاک‌سازی فایل‌های بدون استفاده</button>
        <span className="adm-note-line">
          {def.manualOrder
            ? "ترتیب نمایش با دکمه‌های ↑ ↓ تعیین می‌شود."
            : resource === "news"
              ? "اخبار بر اساس تاریخ انتشار (جدیدترین اول) نمایش داده می‌شوند."
              : resource === "events"
              ? "رویدادها بر اساس زمان شروع مرتب می‌شوند؛ رویدادهای «پایان‌یافته» در سایت نمایش داده نمی‌شوند."
              : ""}
        </span>
      </div>

      {error && <p className="adm-error" role="alert">{error}</p>}
      {notice && <p className="adm-note-line" role="status">{notice}</p>}

      <div className="adm-table-wrap">
        <table className="adm-table adm-content-table">
          <thead>
            <tr>
              {def.manualOrder && <th aria-label="ترتیب" />}
              <th>مورد</th>
              <th>نمایش در سایت</th>
              <th aria-label="عملیات" />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => {
              const s = rowSummary(resource, it);
              return (
                <tr key={it.id} className={it.isActive ? "" : "dim"}>
                  {def.manualOrder && (
                    <td className="adm-move">
                      <button className="adm-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label="بالا">↑</button>
                      <button className="adm-btn" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="پایین">↓</button>
                    </td>
                  )}
                  <td>
                    <div className="adm-item">
                      {s.img && /^(\/|https:\/\/)/.test(s.img) && <img className="adm-thumb" src={s.img} alt="" />}
                      <div>
                        <strong>{s.title}</strong>
                        <small>{s.sub}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <button className={`adm-btn${it.isActive ? "" : " danger"}`} onClick={() => toggle(it)} aria-pressed={it.isActive}>
                      {it.isActive ? "نمایش داده می‌شود" : "مخفی"}
                    </button>
                  </td>
                  <td className="adm-actions">
                    {resource === "events" && it.registration === "site" && (
                      <button className="adm-btn" onClick={() => setRegsFor(it)}>
                        ثبت‌نام‌ها ({toPersianDigits(str(it.registeredCount))})
                      </button>
                    )}
                    <button className="adm-btn" onClick={() => setEditing({ item: it })}>ویرایش</button>
                    <button className="adm-btn danger" onClick={() => remove(it)}>حذف</button>
                  </td>
                </tr>
              );
            })}
            {!loading && items.length === 0 && (
              <tr><td colSpan={4} className="adm-empty">{TITLES[resource].empty}</td></tr>
            )}
            {loading && (
              <tr><td colSpan={4} className="adm-empty">در حال بارگذاری…</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {regsFor && <RegistrationsPanel event={regsFor} onClose={() => setRegsFor(null)} onChanged={refresh} />}

      {editing && (
        <ContentForm
          key={editing.item?.id ?? "new"}
          resource={resource}
          initial={editing.item}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

// ============================================================================================

const isEditable = (f: FieldSpec) => f.kind !== "readonlyText" && f.kind !== "readonlyInt";

function initialValue(f: FieldSpec, initial?: ContentRecord): string {
  const v = initial?.[f.key];
  if (f.kind === "datetime") return v ? toLocalInput(String(v)) : "";
  if (f.kind === "enum") return v ? String(v) : String(f.default ?? f.values?.[0] ?? "");
  if (v !== undefined && v !== null) return String(v);
  return initial ? "" : f.default !== undefined ? String(f.default) : "";
}

function ContentForm({
  resource, initial, onClose, onSaved,
}: { resource: ResourceName; initial?: ContentRecord; onClose: () => void; onSaved: () => void }) {
  const def = RESOURCES[resource];
  const fields = def.fields.filter(isEditable);
  const editing = Boolean(initial);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, initialValue(f, initial)]))
  );
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);

  const set = (key: string, v: string) => setValues((prev) => ({ ...prev, [key]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const payload: Record<string, unknown> = { isActive };
    for (const f of fields) {
      const v = values[f.key] ?? "";
      if (f.kind === "datetime") {
        if (v === "") continue; // news: empty = now (create) / unchanged (edit)
        payload[f.key] = fromLocalInput(v);
      } else payload[f.key] = v;
    }
    setBusy(true);
    try {
      const r = await api(editing ? `/api/admin/gamenet/${resource}/${initial!.id}` : `/api/admin/gamenet/${resource}`, {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(payload),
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
      <form className="adm-modal wide" onSubmit={submit} role="dialog" aria-modal="true" aria-label={TITLES[resource].tab}>
        <div className="adm-modal-head">
          <h2>{editing ? "ویرایش" : "افزودن"} — {TITLES[resource].tab}</h2>
          <button type="button" className="adm-x" onClick={onClose} aria-label="بستن">×</button>
        </div>

        <div className="adm-fields">
          {fields.map((f) => (
            <FieldInput key={f.key} f={f} value={values[f.key] ?? ""} onChange={(v) => set(f.key, v)} error={error?.field === f.key ? error.message : ""} />
          ))}
        </div>

        <label className="adm-check">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          در صفحه گیم‌نت نمایش داده شود
        </label>

        {error && !error.field && <p className="adm-error" role="alert">{error.message}</p>}
        {error?.field && !fields.some((f) => f.key === error.field) && <p className="adm-error" role="alert">{error.message}</p>}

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

function FieldInput({ f, value, onChange, error }: { f: FieldSpec; value: string; onChange: (v: string) => void; error: string }) {
  const optional = f.optional || f.nullable || f.defaultNow;
  const label = `${f.label}${optional ? " (اختیاری)" : ""}`;
  const hint = HINTS[f.key];
  // Images and video clips have their own field (link or upload).
  if (f.kind === "image" || f.kind === "clip" || f.kind === "video") {
    return <MediaField label={f.label} kind={f.kind} value={value} onChange={onChange} required={!optional} error={error} hint={hint} />;
  }

  const ltr = f.kind === "link" || f.kind === "int" || f.key === "duration";
  const wide = f.kind === "link" || (f.kind === "text" && (f.max ?? 0) >= 100);

  let control: ReactNode;
  if (f.kind === "enum") {
    control = (
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {(f.values ?? []).map((v) => (
          <option key={v} value={v}>{ENUM_LABELS[v] ?? v}</option>
        ))}
      </select>
    );
  } else if (f.kind === "datetime") {
    control = <input type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} dir="ltr" />;
  } else if (f.kind === "text" && (f.max ?? 0) >= 200) {
    control = <textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} maxLength={f.max} required={!optional} />;
  } else {
    control = (
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        dir={ltr ? "ltr" : undefined}
        inputMode={f.kind === "int" ? "numeric" : undefined}
        maxLength={f.kind === "text" ? f.max : 500}
        required={!optional && f.kind !== "int"}
      />
    );
  }

  return (
    <label className={wide ? "full" : ""}>
      {label}
      {control}
      {f.kind === "datetime" && value && <small className="adm-hint">{formatDateTimeFa(fromLocalInput(value), true)}</small>}
      {hint && <small className="adm-hint">{hint}</small>}
      {error && <small className="adm-field-error" role="alert">{error}</small>}
    </label>
  );
}

// ============================================================================================
// Registrations made on the site for one event: who signed up and a way to cancel (frees the place).

type Registration = { id: string; name: string; phone: string; teamName: string; status: string; createdAt: string };

function RegistrationsPanel({ event, onClose, onChanged }: { event: ContentRecord; onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api(`/api/admin/gamenet/events/${event.id}/registrations`)
      .then((r) => {
        if (cancelled) return;
        if (r.ok) setRows(r.data.registrations ?? []);
        else setError(r.data.error ?? "دریافت فهرست انجام نشد.");
      })
      .catch(() => !cancelled && setError("اتصال به سرور برقرار نشد."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [event.id, reload]);

  async function cancel(r: Registration) {
    if (!window.confirm(`ثبت‌نام «${r.name}» لغو شود؟ جای او آزاد می‌شود.`)) return;
    setError("");
    const res = await api(`/api/admin/gamenet/events/${event.id}/registrations/${r.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "cancelled" }),
    });
    if (!res.ok) return setError(res.data.error ?? "لغو انجام نشد.");
    setReload((n) => n + 1);
    onChanged();
  }

  const active = rows.filter((r) => r.status === "confirmed" || r.status === "pending").length;
  return (
    <div className="adm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="adm-modal wide" role="dialog" aria-modal="true" aria-label="ثبت‌نام‌های رویداد">
        <div className="adm-modal-head">
          <h2>ثبت‌نام‌ها — {str(event.title)}</h2>
          <button type="button" className="adm-x" onClick={onClose} aria-label="بستن">×</button>
        </div>
        <p className="adm-note-line">
          {toPersianDigits(active)} ثبت‌نام فعال از سایت
          {event.capacityTotal ? ` · ظرفیت ${toPersianDigits(str(event.spotsTaken))} از ${toPersianDigits(str(event.capacityTotal))} (با احتساب ثبت‌نام دستی)` : ""}
        </p>
        {error && <p className="adm-error" role="alert">{error}</p>}
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr><th>نام</th><th>موبایل</th><th>تیم</th><th>وضعیت</th><th>زمان</th><th aria-label="عملیات" /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.status === "confirmed" || r.status === "pending" ? "" : "dim"}>
                  <td>{r.name}</td>
                  <td dir="ltr">{r.phone}</td>
                  <td>{r.teamName || "—"}</td>
                  <td>{REG_STATUS[r.status] ?? r.status}</td>
                  <td>{formatDateTimeFa(r.createdAt)}</td>
                  <td className="adm-actions">
                    {(r.status === "confirmed" || r.status === "pending") && (
                      <button className="adm-btn danger" onClick={() => cancel(r)}>لغو</button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && rows.length === 0 && <tr><td colSpan={6} className="adm-empty">هنوز کسی از طریق سایت ثبت‌نام نکرده است.</td></tr>}
              {loading && <tr><td colSpan={6} className="adm-empty">در حال بارگذاری…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
