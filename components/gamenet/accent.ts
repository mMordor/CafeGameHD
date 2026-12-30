// Maps the color TOKENS stored by the admin (see lib/gamenet/resources.ts) to fixed Tailwind
// classes. Classes must appear literally in the source for Tailwind to generate them, which is why
// the database stores tokens and not class strings.
import type { AccentColor, EventStatus } from "@/lib/gamenet/resources";

export const NEWS_BADGE: Record<AccentColor, string> = {
  cyan: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
  fuchsia: "text-fuchsia-400 bg-fuchsia-500/10 border-fuchsia-500/20",
  amber: "text-amber-400 bg-amber-500/10 border-amber-500/20",
  rose: "text-rose-400 bg-rose-500/10 border-rose-500/20",
  emerald: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
  violet: "text-violet-400 bg-violet-500/10 border-violet-500/20",
};

export const EVENT_BUTTON: Record<AccentColor, string> = {
  cyan: "bg-cyan-500 hover:bg-cyan-400 text-gray-950 shadow-cyan-500/20",
  fuchsia: "bg-fuchsia-600 hover:bg-fuchsia-500 text-white shadow-fuchsia-600/20",
  amber: "bg-amber-500 hover:bg-amber-400 text-gray-950 shadow-amber-500/20",
  rose: "bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/20",
  emerald: "bg-emerald-500 hover:bg-emerald-400 text-gray-950 shadow-emerald-500/20",
  violet: "bg-violet-600 hover:bg-violet-500 text-white shadow-violet-600/20",
};

export const EVENT_STATUS: Record<EventStatus, { label: string; badge: string }> = {
  open: { label: "ثبت‌نام فعال", badge: "bg-cyan-500/10 border-cyan-500/30 text-cyan-400" },
  almost_full: { label: "تکمیل ظرفیت نزدیک", badge: "bg-amber-500/10 border-amber-500/30 text-amber-400" },
  full: { label: "ظرفیت تکمیل", badge: "bg-rose-500/10 border-rose-500/30 text-rose-400" },
  closed: { label: "ثبت‌نام بسته", badge: "bg-gray-500/10 border-gray-500/30 text-gray-400" },
  finished: { label: "پایان‌یافته", badge: "bg-gray-500/10 border-gray-500/30 text-gray-400" },
};
