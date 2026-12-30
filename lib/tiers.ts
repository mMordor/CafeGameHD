// Admin-managed tiers (kinds of bookable devices): validation of the dashboard's input and the mapping
// between database rows and the Tier objects the app uses. Pure: no database, no Next.
import { THEME_PRESETS, UNITS } from "./config";
import type { SpecRow, ThemePresetId, Tier, TierKind } from "./config";
import { normalizeDigits } from "./format";
import { cleanText } from "./gamenet/parse";

export const TIER_KINDS: readonly TierKind[] = ["pc", "console"];
export const THEME_PRESET_IDS = Object.keys(THEME_PRESETS) as ThemePresetId[];
export const TIER_ID = /^[a-z0-9][a-z0-9-]{0,29}$/;
export const MAX_SPECS = 20;

// What is stored in system_tiers (camelCase view of the row).
export type TierRow = {
  id: string;
  kind: TierKind;
  nameFa: string;
  nameEn: string;
  unitFa: string;
  unitPluralFa: string;
  description: string;
  pricePerSeatHour: number;
  seats: number;
  specs: SpecRow[];
  themePreset: ThemePresetId;
  active: boolean;
  sortOrder: number;
};

export function tierFromRow(r: TierRow): Tier {
  const preset = THEME_PRESETS[r.themePreset] ?? THEME_PRESETS.neon;
  return { ...r, themePreset: THEME_PRESETS[r.themePreset] ? r.themePreset : "neon", theme: preset.theme };
}

// Spec rows the app code looks up by key (About page text); other rows get a positional key.
const KNOWN_KEYS: Record<string, string> = {
  "پردازنده": "cpu", "کارت گرافیک": "gpu", "رم": "ram", "حافظه": "storage", "مانیتور": "monitor",
  "تجهیزات": "gear", "کنسول": "console", "دسته": "controller",
};
export const specKey = (label: string, index: number): string => KNOWN_KEYS[label] ?? `spec${index + 1}`;

export type TierInput = {
  nameFa: string;
  nameEn: string;
  kind: TierKind;
  description: string;
  pricePerSeatHour: number;
  seats: number;
  specs: SpecRow[];
  themePreset: ThemePresetId;
  active: boolean;
};
export type TierParse = { ok: true; value: Partial<TierInput> } | { ok: false; field: string; error: string };
const fail = (field: string, error: string): TierParse => ({ ok: false, field, error });

function parseInt0(raw: unknown, min: number, max: number): number | null {
  const text = typeof raw === "string" ? normalizeDigits(raw).replace(/[,\s٬]/g, "") : "";
  const n = typeof raw === "number" ? raw : text !== "" ? Number(text) : NaN; // "" is not a number (Number("") is 0)
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

// mode "create": nameFa, price and seats are required, the rest get defaults.
// mode "update": only the fields that are present are validated and returned.
export function parseTierInput(body: Record<string, unknown>, mode: "create" | "update"): TierParse {
  const out: Partial<TierInput> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined;

  if (has("nameFa") || mode === "create") {
    const v = typeof body.nameFa === "string" ? cleanText(body.nameFa) : "";
    if (v.length < 1 || v.length > 60) return fail("nameFa", "نام فارسی را وارد کنید (حداکثر ۶۰ نویسه).");
    out.nameFa = v;
  }
  if (has("nameEn")) {
    const v = typeof body.nameEn === "string" ? cleanText(body.nameEn) : null;
    if (v === null || v.length > 40) return fail("nameEn", "نام انگلیسی حداکثر ۴۰ نویسه می‌تواند باشد.");
    out.nameEn = v;
  } else if (mode === "create") out.nameEn = "";
  if (has("kind") || mode === "create") {
    if (!TIER_KINDS.includes(body.kind as TierKind)) return fail("kind", "نوع دستگاه (سیستم یا کنسول) را انتخاب کنید.");
    out.kind = body.kind as TierKind;
  }
  if (has("description")) {
    const v = typeof body.description === "string" ? cleanText(body.description) : null;
    if (v === null || v.length > 200) return fail("description", "توضیحات حداکثر ۲۰۰ نویسه می‌تواند باشد.");
    out.description = v;
  } else if (mode === "create") out.description = "";
  if (has("pricePerSeatHour") || mode === "create") {
    const v = parseInt0(body.pricePerSeatHour, 0, 100_000_000);
    if (v === null) return fail("pricePerSeatHour", "قیمت هر ساعت را به تومان و به‌صورت عدد صحیح وارد کنید.");
    out.pricePerSeatHour = v;
  }
  if (has("seats") || mode === "create") {
    const v = parseInt0(body.seats, 0, 500);
    if (v === null) return fail("seats", "تعداد دستگاه‌ها باید عددی بین ۰ تا ۵۰۰ باشد.");
    out.seats = v;
  }
  if (has("themePreset")) {
    if (!THEME_PRESET_IDS.includes(body.themePreset as ThemePresetId)) return fail("themePreset", "طرح رنگی نامعتبر است.");
    out.themePreset = body.themePreset as ThemePresetId;
  } else if (mode === "create") out.themePreset = body.kind === "console" ? "playstation" : "neon";
  if (has("active")) {
    if (typeof body.active !== "boolean") return fail("active", "وضعیت فعال بودن نامعتبر است.");
    out.active = body.active;
  } else if (mode === "create") out.active = true;

  if (has("specs") || mode === "create") {
    const raw = has("specs") ? body.specs : [];
    if (!Array.isArray(raw) || raw.length > MAX_SPECS) return fail("specs", `حداکثر ${MAX_SPECS} ردیف مشخصات مجاز است.`);
    const specs: SpecRow[] = [];
    for (const [i, row] of raw.entries()) {
      const r = (row ?? {}) as Record<string, unknown>;
      const label = typeof r.label === "string" ? cleanText(r.label) : "";
      const value = typeof r.value === "string" ? cleanText(r.value) : "";
      if (label === "" && value === "") continue; // blank rows are dropped
      if (label.length < 1 || label.length > 40 || value.length < 1 || value.length > 120) {
        return fail("specs", `ردیف ${i + 1} مشخصات: عنوان (تا ۴۰ نویسه) و مقدار (تا ۱۲۰ نویسه) هر دو لازم است.`);
      }
      specs.push({ key: specKey(label, specs.length), label, value });
    }
    out.specs = specs;
  }
  return { ok: true, value: out };
}

export const unitsFor = (kind: TierKind) => UNITS[kind];

// Id for a new tier: a slug of the English name (or "tier"), made unique with a numeric suffix.
export function newTierId(nameEn: string, taken: ReadonlySet<string>): string {
  const base = nameEn.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "tier";
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now() % 100000}`;
}
