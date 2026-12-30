// Display helpers for the gamenet page: Jalali date + time in the business timezone.
// Deterministic for a given ISO string, so server and client renders match.
import { SITE } from "../config";

// "۲۷ آبان ۱۴۰۵ - ۱۴:۳۰"; with weekday: "پنجشنبه ۲۷ آبان ۱۴۰۵ - ۱۴:۳۰"
export function formatDateTimeFa(iso: string, withWeekday = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // Built from parts (like lib/format.ts) so the order is always "weekday day month year".
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: SITE.timeZone,
  }).formatToParts(d)) p[part.type] = part.value;
  const date = `${withWeekday ? `${p.weekday} ` : ""}${p.day} ${p.month} ${p.year}`;
  const time = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: SITE.timeZone }).format(d);
  return `${date} - ${time}`;
}
