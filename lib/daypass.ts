// Daypass: a package the admin defines (name, fixed hours window such as 14-19, the tiers it includes and ONE
// fixed price). A customer picks a package and a date; if the whole window is free on every included tier,
// they pay the fixed price and ONE device of EACH included tier is held for them for that window.
// Pure module: no database, no Next.
import { SITE, VERIFY, getTier, isKnownTierId, isTierId } from "./config";
import type { Source, Status, TierId } from "./config";
import { normalizeDigits, toPersianDigits } from "./format";
import { cleanText } from "./gamenet/parse";
import { normalizePhone } from "./phone";
import { canReserve } from "./domain/reservation";
import type { NewReservation, Reservation } from "./domain/reservation";
import { businessNow, isoAddDays, isValidISODate } from "./time";
import type { NowInfo } from "./time";

export type DaypassPackage = {
  id: string;
  name: string;
  startHour: number; // first hour of the window
  endHour: number; // the hour the window ends (exclusive): 14-19 means 14:00 to 19:00
  price: number; // toman, one fixed price for the whole package (not multiplied by anything)
  tierIds: TierId[]; // one device of EACH of these is held
  active: boolean;
  sortOrder: number;
};

export const packageHours = (p: Pick<DaypassPackage, "startHour" | "endHour">): number => p.endHour - p.startHour;

export const MAX_PRICE = 100_000_000;
export const MAX_TIERS = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ----------------------------------------------------------------------------- admin input: a package

export type PackageInput = { name: string; startHour: number; endHour: number; price: number; tierIds: TierId[]; active: boolean };
export type PackageParse = { ok: true; value: Partial<PackageInput> } | { ok: false; field: string; error: string };
const fail = (field: string, error: string): PackageParse => ({ ok: false, field, error });

const toInt = (raw: unknown): number | null => {
  const text = typeof raw === "string" ? normalizeDigits(raw).replace(/[,\s٬]/g, "") : "";
  const n = typeof raw === "number" ? raw : text !== "" ? Number(text) : NaN;
  return Number.isInteger(n) ? n : null;
};

// mode "create": every field is required except `active` (default true). mode "update": only what is sent.
// The hours window and the tiers are checked together with the stored values by the route (checkWindow).
export function parsePackageInput(body: Record<string, unknown>, mode: "create" | "update"): PackageParse {
  const out: Partial<PackageInput> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined;

  if (has("name") || mode === "create") {
    const v = typeof body.name === "string" ? cleanText(body.name) : "";
    if (v.length < 1 || v.length > 60) return fail("name", "نام پکیج را وارد کنید (حداکثر ۶۰ نویسه).");
    out.name = v;
  }
  for (const [key, label] of [["startHour", "ساعت شروع"], ["endHour", "ساعت پایان"]] as const) {
    if (has(key) || mode === "create") {
      const v = toInt(body[key]);
      if (v === null || v < SITE.openHour || v > SITE.closeHour) {
        return fail(key, `${label} باید عددی بین ${toPersianDigits(SITE.openHour)} و ${toPersianDigits(SITE.closeHour)} باشد.`);
      }
      out[key] = v;
    }
  }
  if (has("price") || mode === "create") {
    const v = toInt(body.price);
    if (v === null || v < 1 || v > MAX_PRICE) return fail("price", "قیمت را به تومان و به‌صورت عدد صحیح (بیشتر از صفر) وارد کنید.");
    out.price = v;
  }
  if (has("tierIds") || mode === "create") {
    const raw = body.tierIds;
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_TIERS || !raw.every((t) => typeof t === "string")) {
      return fail("tierIds", "حداقل یک نوع سیستم یا کنسول را انتخاب کنید.");
    }
    const ids = [...new Set(raw as string[])];
    if (!ids.every((id) => isTierId(id))) return fail("tierIds", "نوع سیستم انتخاب‌شده معتبر یا فعال نیست.");
    out.tierIds = ids;
  }
  if (has("active")) {
    if (typeof body.active !== "boolean") return fail("active", "وضعیت فعال بودن نامعتبر است.");
    out.active = body.active;
  } else if (mode === "create") out.active = true;
  return { ok: true, value: out };
}

// The window of the merged package (stored values + the patch) must be a real, positive range.
export function checkWindow(p: Pick<DaypassPackage, "startHour" | "endHour">): { field: string; error: string } | null {
  if (p.endHour <= p.startHour) return { field: "endHour", error: "ساعت پایان باید بعد از ساعت شروع باشد." };
  return null;
}

// ----------------------------------------------------------------------------- availability of a date

export type PackageBlocker = "PAST" | "STARTED" | "TOO_FAR" | "TIER_INACTIVE";

// Why a package cannot be bought for `date` regardless of capacity (null = fine). Staff may book today even
// when the window has started, and further ahead.
export function packageBlocker(p: DaypassPackage, date: string, now: NowInfo, staff = false): PackageBlocker | null {
  if (!p.active || p.tierIds.some((t) => !isTierId(t))) return "TIER_INACTIVE";
  if (date < now.date) return "PAST";
  if (date > isoAddDays(now.date, staff ? SITE.staffWindowDays : SITE.onlineWindowDays)) return "TOO_FAR";
  if (!staff && date === now.date && p.startHour <= now.hour) return "STARTED";
  return null;
}

export const BLOCKER_MESSAGES: Record<PackageBlocker | "FULL", string> = {
  PAST: "تاریخ انتخاب‌شده گذشته است.",
  STARTED: "ساعت شروع این پکیج امروز گذشته است. تاریخ دیگری را انتخاب کنید.",
  TOO_FAR: `رزرو حداکثر تا ${toPersianDigits(SITE.onlineWindowDays)} روز آینده ممکن است.`,
  TIER_INACTIVE: "این پکیج فعلاً قابل رزرو نیست.",
  FULL: "برای این تاریخ ظرفیت کافی نیست.",
};

// One device of every included tier must be free for the whole window. `listByTier` holds the blocking
// reservations of that date for each tier (daypass bookings included), `capacityOf` the number of devices.
export function packageFits(
  p: DaypassPackage,
  date: string,
  listByTier: Record<string, Reservation[]>,
  capacityOf: (tier: TierId) => number,
  ignoreId?: string
): boolean {
  return p.tierIds.every((tier) =>
    canReserve({ tier, date, startHour: p.startHour, seatCount: 1, hours: packageHours(p) }, listByTier[tier] ?? [], capacityOf(tier), ignoreId)
  );
}

// ----------------------------------------------------------------------------- booking input and draft

export type DaypassBookingInput = { packageId: string; date: string; name: string; phone: string; note: string };
export type BookingParse = { ok: true; value: DaypassBookingInput } | { ok: false; field: string; error: string };
const bfail = (field: string, error: string): BookingParse => ({ ok: false, field, error });

// Customer (staff: false) or staff booking of a daypass. The price is NEVER an input.
export function parseDaypassBooking(
  body: Record<string, unknown>,
  opts: { staff: boolean; now?: NowInfo; allowPastDate?: boolean }
): BookingParse {
  const now = opts.now ?? businessNow();
  if (typeof body.packageId !== "string" || !UUID.test(body.packageId)) return bfail("packageId", "پکیج را انتخاب کنید.");
  if (!isValidISODate(body.date)) return bfail("date", "تاریخ نامعتبر است.");
  if (body.date < now.date && !opts.allowPastDate) return bfail("date", BLOCKER_MESSAGES.PAST);
  const windowDays = opts.staff ? SITE.staffWindowDays : SITE.onlineWindowDays;
  if (body.date > isoAddDays(now.date, windowDays)) return bfail("date", BLOCKER_MESSAGES.TOO_FAR);

  const name = cleanText(String(body.name ?? ""));
  if (name.length < 2 || name.length > 60) return bfail("name", "نام و نام خانوادگی را وارد کنید (۲ تا ۶۰ نویسه).");

  const rawPhone = String(body.phone ?? "").trim();
  let phone = "";
  if (rawPhone !== "" || !opts.staff) {
    const p = normalizePhone(rawPhone);
    if (!p) return bfail("phone", "شماره موبایل معتبر وارد کنید (مثل ۰۹۱۲۳۴۵۶۷۸۹).");
    phone = p;
  }
  const note = cleanText(String(body.note ?? ""));
  if (note.length > 200) return bfail("note", "توضیحات حداکثر ۲۰۰ نویسه می‌تواند باشد.");
  return { ok: true, value: { packageId: body.packageId, date: body.date, name, phone, note } };
}

// The record to store. Everything about money comes from the package: one fixed price, one device of each tier.
export function daypassDraft(
  p: DaypassPackage,
  input: DaypassBookingInput,
  meta: { source: Source; status: Status; createdBy?: string; nowMs?: number; paymentStatus?: "none" | "pending" | "paid" }
): NewReservation {
  const draft: NewReservation = {
    tier: p.tierIds[0],
    seatCount: 1,
    date: input.date,
    startHour: p.startHour,
    hours: packageHours(p),
    name: input.name,
    phone: input.phone,
    note: input.note,
    status: meta.status,
    source: meta.source,
    // For a daypass "per seat" is the whole package price: the total is a fixed price, not rate x hours.
    pricePerSeat: p.price,
    total: p.price,
    paymentExpiresAt: meta.source === "online" ? new Date((meta.nowMs ?? Date.now()) + VERIFY.holdMinutes * 60_000).toISOString() : null,
    kind: "daypass",
    packageId: p.id,
    packageName: p.name,
    daypassTiers: p.tierIds,
    paymentStatus: meta.paymentStatus ?? "pending",
  };
  if (meta.createdBy) draft.createdBy = meta.createdBy;
  return draft;
}

// "پی‌سی + کنسول" style label of the tiers a daypass includes.
export const tierNames = (ids: readonly string[]): string =>
  ids.map((id) => (isKnownTierId(id) ? getTier(id).nameFa : id)).join(" + ");

// Staff editing an existing daypass booking: only the date and the customer's details can change (the package,
// its window and its price are fixed when it is booked).
export const NO_PACKAGE = "00000000-0000-4000-8000-000000000000";
export const parseDaypassEdit = (body: Record<string, unknown>, now?: NowInfo): BookingParse =>
  parseDaypassBooking({ ...body, packageId: NO_PACKAGE }, { staff: true, allowPastDate: true, now });
