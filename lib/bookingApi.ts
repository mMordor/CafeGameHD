// Shared mapping from store results to HTTP responses (public and staff booking routes).
import { SITE, TIERS } from "./config";
import { toPersianDigits } from "./format";
import { jsonError } from "./http";
import type { Reservation } from "./domain/reservation";
import type { CreateResult } from "./storage/types";

export function createFailure(r: Extract<CreateResult, { ok: false }>, staff: boolean, tierId?: string): Response {
  const tier = TIERS.find((t) => t.id === tierId);
  const plural = tier?.unitPluralFa ?? "سیستم‌ها";
  switch (r.code) {
    case "CONFLICT":
      return jsonError(409, "SEAT_TAKEN", `ظرفیت ${plural} برای این ساعت کافی نیست. ساعت یا تعداد کمتری انتخاب کنید.`);
    case "DUPLICATE":
      return jsonError(409, "DUPLICATE", "این رزرو قبلاً ثبت شده است.");
    case "PHONE_LIMIT":
      return jsonError(
        429,
        "PHONE_LIMIT",
        `برای هر شماره تلفن حداکثر ${toPersianDigits(SITE.maxActiveBookingsPerPhone)} رزرو فعال امکان‌پذیر است. برای تغییر رزرو با ما تماس بگیرید.`
      );
    default:
      console.error(`[booking] serial space exhausted (staff=${staff})`);
      return jsonError(503, "SERIAL_EXHAUSTED", "ظرفیت کدهای رزرو موقتاً تکمیل است. لطفاً بعداً تلاش کنید یا تماس بگیرید.");
  }
}

// Only what the customer needs. No internal id, no name/phone echo.
export function publicReservation(
  r: Pick<Reservation, "serial" | "tier" | "seatCount" | "date" | "startHour" | "hours" | "pricePerSeat" | "total" | "status" | "paymentExpiresAt"> &
    Partial<Pick<Reservation, "kind" | "packageName" | "daypassTiers" | "paymentStatus">>
) {
  return {
    kind: r.kind ?? "hourly",
    // Daypass: the package name and every tier it holds a device of.
    packageName: r.packageName ?? "",
    tiers: r.kind === "daypass" && r.daypassTiers?.length ? r.daypassTiers : [r.tier],
    paymentStatus: r.paymentStatus ?? "none",
    serial: r.serial,
    tier: r.tier,
    seatCount: r.seatCount,
    date: r.date,
    startHour: r.startHour,
    hours: r.hours,
    pricePerSeat: r.pricePerSeat,
    total: r.total,
    status: r.status,
    // Deadline of the current waiting phase (SMS code, then payment for a daypass); after it the booking expires.
    verifyBy: r.paymentExpiresAt,
  };
}
