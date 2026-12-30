// Rules of event (tournament) registration on the /gamenet page. Pure: no database, no Next.
//
// Flow (same idea as PC reservations, no payment):
//   1. POST .../register         → a PENDING registration that holds one place until expires_at,
//                                  and an SMS code goes to the visitor's mobile
//   2. POST .../register/verify  → right code → CONFIRMED (management is texted)
//                                  too many wrong codes / deadline passed → EXPIRED (place released)
// An admin can cancel a registration later (place released). One active registration per phone per event.
import { normalizePhone } from "../phone";
import { cleanText } from "./parse";
import type { EventStatus } from "./resources";

export const REGISTRATION_STATUSES = ["pending", "confirmed", "cancelled", "expired"] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

export type RegistrationInput = { name: string; phone: string; teamName: string };
export type RegistrationParse = { ok: true; value: RegistrationInput } | { ok: false; field: string; error: string };

export function parseRegistrationInput(body: Record<string, unknown>): RegistrationParse {
  if (typeof body.name !== "string") return { ok: false, field: "name", error: "نام و نام خانوادگی را وارد کنید." };
  const name = cleanText(body.name);
  if (name.length < 2) return { ok: false, field: "name", error: "نام و نام خانوادگی را وارد کنید." };
  if (name.length > 80) return { ok: false, field: "name", error: "نام حداکثر ۸۰ نویسه می‌تواند باشد." };

  const phone = normalizePhone(body.phone);
  if (!phone) return { ok: false, field: "phone", error: "شماره موبایل معتبر وارد کنید (مثل ۰۹۱۲۳۴۵۶۷۸۹)." };

  let teamName = "";
  if (body.teamName !== undefined && body.teamName !== null) {
    if (typeof body.teamName !== "string") return { ok: false, field: "teamName", error: "نام تیم نامعتبر است." };
    teamName = cleanText(body.teamName);
    if (teamName.length > 60) return { ok: false, field: "teamName", error: "نام تیم حداکثر ۶۰ نویسه می‌تواند باشد." };
  }
  return { ok: true, value: { name, phone, teamName } };
}

// Why a visitor cannot register right now (null = they can).
export type RegistrationBlocker = "NOT_OPEN" | "STARTED" | "FULL";

export type EventFacts = {
  isActive: boolean;
  registration: string; // "site" | "link"
  status: EventStatus; // as stored (set by the admin)
  startAt: string; // ISO
  capacityTotal: number | null;
  spotsTaken: number; // manual places + confirmed + live pending registrations
};

export function registrationBlocker(e: EventFacts, now: Date = new Date()): RegistrationBlocker | null {
  if (!e.isActive || e.registration !== "site" || e.status === "closed" || e.status === "finished") return "NOT_OPEN";
  if (new Date(e.startAt).getTime() <= now.getTime()) return "STARTED";
  if (e.status === "full" || (e.capacityTotal !== null && e.spotsTaken >= e.capacityTotal)) return "FULL";
  return null;
}

// The status shown to visitors: the admin's choice, corrected by what actually happened.
export function effectiveEventStatus(
  e: Pick<EventFacts, "status" | "startAt" | "capacityTotal" | "spotsTaken">,
  now: Date = new Date()
): EventStatus {
  if (e.status === "finished" || e.status === "closed") return e.status;
  if (new Date(e.startAt).getTime() <= now.getTime()) return "closed"; // started, not marked finished yet
  if (e.status === "full" || (e.capacityTotal !== null && e.spotsTaken >= e.capacityTotal)) return "full";
  if (e.status === "almost_full") return "almost_full";
  if (e.capacityTotal !== null && e.capacityTotal > 0 && e.spotsTaken / e.capacityTotal >= 0.8) return "almost_full";
  return "open";
}

export const REGISTRATION_ERRORS: Record<RegistrationBlocker | "NOT_FOUND" | "ALREADY_REGISTERED", { status: number; message: string }> = {
  NOT_FOUND: { status: 404, message: "رویداد پیدا نشد." },
  NOT_OPEN: { status: 409, message: "ثبت‌نام این رویداد باز نیست." },
  STARTED: { status: 409, message: "این رویداد شروع شده و ثبت‌نام بسته است." },
  FULL: { status: 409, message: "ظرفیت این رویداد تکمیل شده است." },
  ALREADY_REGISTERED: { status: 409, message: "شما قبلاً در این رویداد ثبت‌نام کرده‌اید." },
};
