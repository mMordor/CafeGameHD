// Validation of admin input for the gamenet content blocks (pure: no database, no Next imports).
// Shared by the API routes and the seed script, so seeded data obeys the same rules as typed data.
import { normalizeDigits } from "../format";
import type { FieldSpec, ResourceDef } from "./resources";
import { parseClipUrl, parseVideoUrl } from "./video";

export type ParseOk = {
  ok: true;
  columns: Record<string, unknown>; // snake_case column -> value, ready for SQL
  record: Record<string, unknown>; // camelCase key -> value, used for cross-field checks
};
export type ParseFail = { ok: false; field: string; error: string };
export type ParseResult = ParseOk | ParseFail;

const fail = (field: string, error: string): ParseFail => ({ ok: false, field, error });

// Strips control / bidi-override characters and collapses whitespace (ZWNJ is kept: Persian needs it).
export const cleanText = (v: string): string =>
  v
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const LOCAL_PATH = /^\/(?!\/)[^\s\\]*$/;
const ANCHOR = /^#[A-Za-z0-9_-]{1,60}$/;
const MAX_URL = 500;

// "/reserve", "/images/x.jpg", "#tournaments" (links only) or an https:// address. Nothing else:
// no javascript:, data:, http:, or protocol-relative "//host" URLs.
function validUrl(v: string, allowAnchor: boolean): boolean {
  if (v.length > MAX_URL) return false;
  if (LOCAL_PATH.test(v)) return true;
  if (allowAnchor && ANCHOR.test(v)) return true;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !/\s/.test(v);
  } catch {
    return false;
  }
}

type FieldOut = { ok: true; cols: Record<string, unknown>; rec: Record<string, unknown> } | ParseFail;
const one = (f: FieldSpec, value: unknown): FieldOut => ({ ok: true, cols: { [f.column]: value }, rec: { [f.key]: value } });

function parseField(f: FieldSpec, raw: unknown): FieldOut {
  switch (f.kind) {
    case "text": {
      if (typeof raw !== "string") return fail(f.key, `${f.label} نامعتبر است.`);
      const v = cleanText(raw);
      if (v === "" && f.optional) return one(f, "");
      const min = f.min ?? 1;
      if (v.length < min) return fail(f.key, `${f.label} را وارد کنید.`);
      if (f.max !== undefined && v.length > f.max) return fail(f.key, `${f.label} حداکثر ${f.max} نویسه می‌تواند باشد.`);
      if (f.pattern && !f.pattern.test(v)) return fail(f.key, f.patternError ?? `${f.label} نامعتبر است.`);
      return one(f, v);
    }
    case "link":
    case "image": {
      if (typeof raw !== "string") return fail(f.key, `${f.label} نامعتبر است.`);
      const v = raw.trim();
      if (v === "") return f.optional ? one(f, "") : fail(f.key, `${f.label} را وارد کنید.`);
      if (!validUrl(v, f.kind === "link"))
        return fail(f.key, `${f.label} باید آدرس https:// یا مسیر داخلی سایت (مثل /images/a.jpg) باشد.`);
      return one(f, v);
    }
    case "clip": {
      if (typeof raw !== "string") return fail(f.key, `${f.label} نامعتبر است.`);
      const v = raw.trim();
      if (v === "") return f.optional ? one(f, "") : fail(f.key, `${f.label} را وارد کنید.`);
      const clip = parseClipUrl(v);
      if (!clip) return fail(f.key, `${f.label} باید لینک یوتیوب، آدرس https:// یک فایل mp4/webm/ogg یا فایل آپلودشده باشد.`);
      return one(f, clip);
    }
    case "enum": {
      if (typeof raw !== "string" || !(f.values ?? []).includes(raw)) return fail(f.key, `${f.label} نامعتبر است.`);
      return one(f, raw);
    }
    case "int": {
      if (raw === null || raw === "") {
        return f.nullable ? one(f, null) : fail(f.key, `${f.label} را وارد کنید.`);
      }
      const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(normalizeDigits(raw).replace(/[,\s٬]/g, "")) : NaN;
      if (!Number.isInteger(n)) return fail(f.key, `${f.label} باید یک عدد صحیح باشد.`);
      if (f.min !== undefined && n < f.min) return fail(f.key, `${f.label} نمی‌تواند کمتر از ${f.min} باشد.`);
      if (f.max !== undefined && n > f.max) return fail(f.key, `${f.label} نمی‌تواند بیشتر از ${f.max} باشد.`);
      return one(f, n);
    }
    case "datetime": {
      if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(raw.trim())) return fail(f.key, `${f.label} نامعتبر است.`);
      const t = Date.parse(raw.trim());
      if (Number.isNaN(t)) return fail(f.key, `${f.label} نامعتبر است.`);
      const d = new Date(t);
      if (d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) return fail(f.key, `${f.label} نامعتبر است.`);
      return one(f, d.toISOString());
    }
    case "video": {
      if (typeof raw !== "string") return fail(f.key, `${f.label} نامعتبر است.`);
      const v = raw.trim();
      if (v === "") return fail(f.key, `${f.label} را وارد کنید.`);
      const parsed = parseVideoUrl(v);
      if (!parsed) return fail(f.key, "لینک ویدیو معتبر نیست. لینک آپارات، یوتیوب یا فایل mp4/webm (https) وارد کنید.");
      // Keep the clean link, not the pasted iframe code.
      const source = v.length <= MAX_URL && !/<iframe/i.test(v) ? v : parsed.embedUrl;
      return {
        ok: true,
        cols: { [f.column]: source, provider: parsed.provider, embed_url: parsed.embedUrl },
        rec: { [f.key]: source, provider: parsed.provider, embedUrl: parsed.embedUrl },
      };
    }
    default:
      return fail(f.key, `${f.label} قابل ویرایش نیست.`);
  }
}

// What a MISSING field becomes on create. `undefined` = the field is required.
function createDefault(f: FieldSpec): { value: unknown } | { skip: true } | undefined {
  if (f.default !== undefined) return { value: f.default };
  if (f.defaultNow) return { skip: true }; // the database fills in now()
  if (f.kind === "text" || f.kind === "link" || f.kind === "image" || f.kind === "clip") return f.optional ? { value: "" } : undefined;
  if (f.kind === "int") return f.nullable ? { value: null } : undefined;
  return undefined;
}

const isReadonly = (f: FieldSpec) => f.kind === "readonlyText" || f.kind === "readonlyInt";

// mode "create": every required field must be present, missing optional ones get their defaults.
// mode "update": only the fields present in the body are validated and returned.
export function parseResource(def: ResourceDef, body: Record<string, unknown>, mode: "create" | "update"): ParseResult {
  const columns: Record<string, unknown> = {};
  const record: Record<string, unknown> = {};

  for (const f of def.fields) {
    if (isReadonly(f)) continue;
    const present = Object.prototype.hasOwnProperty.call(body, f.key) && body[f.key] !== undefined;
    if (!present) {
      if (mode === "update") continue;
      const d = createDefault(f);
      if (!d) return fail(f.key, `${f.label} را وارد کنید.`);
      if ("value" in d) {
        columns[f.column] = d.value;
        record[f.key] = d.value;
      }
      continue;
    }
    const out = parseField(f, body[f.key]);
    if (!out.ok) return out;
    Object.assign(columns, out.cols);
    Object.assign(record, out.rec);
  }

  if (Object.prototype.hasOwnProperty.call(body, "isActive") && body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") return fail("isActive", "وضعیت نمایش نامعتبر است.");
    columns.is_active = body.isActive;
    record.isActive = body.isActive;
  }

  if (mode === "create") {
    const bad = def.check?.(record);
    if (bad) return fail(bad.field, bad.error);
  }
  return { ok: true, columns, record };
}

// Cross-field rule on a merged record (stored values + the patch). Used by updates.
export function checkMerged(def: ResourceDef, merged: Record<string, unknown>): ParseFail | null {
  const bad = def.check?.(merged);
  return bad ? fail(bad.field, bad.error) : null;
}
