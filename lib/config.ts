// Single source of truth for business data: hours, tiers, prices, capacities, specs, themes.
// Edit here, not in components.

const intEnv = (v: string | undefined, fallback: number) => {
  if (v === undefined || v.trim() === "") return fallback;
  const n = Number(v);
  return Number.isInteger(n) ? n : fallback;
};

export const SITE = {
  name: "Cafe HD",
  // Business timezone. The default is a PLACEHOLDER (assumed from the Persian/Toman audience).
  // Set NEXT_PUBLIC_BUSINESS_TIMEZONE to the real one. All "today / past hour" decisions use it,
  // never the server's or the visitor's own clock.
  timeZone: process.env.NEXT_PUBLIC_BUSINESS_TIMEZONE || "Asia/Tehran",
  // Bookable hours (24h) and longest booking. PLACEHOLDER defaults, not confirmed business rules.
  // Bookings cannot cross midnight: start + duration must be <= closeHour (24 = midnight).
  openHour: intEnv(process.env.NEXT_PUBLIC_OPEN_HOUR, 10),
  closeHour: intEnv(process.env.NEXT_PUBLIC_CLOSE_HOUR, 24),
  maxHours: intEnv(process.env.NEXT_PUBLIC_MAX_HOURS, 5),
  onlineWindowDays: 14, // how far ahead customers may book online
  staffWindowDays: 180, // how far ahead staff may book
  maxActiveBookingsPerPhone: 3, // anti-abuse cap for online bookings
  pcModelUrl: process.env.NEXT_PUBLIC_PC_MODEL_URL ?? "",
};

// A tier is one kind of bookable device ("PC", "PlayStation 5", ...). Tiers are managed by the admin in
// the dashboard (name, price, number of devices, specs) and stored in the database; DEFAULT_TIERS
// below only fills an empty database (npm run migrate) and is the fallback for tests and tools.
export type TierId = string;
// "pc" = gaming PC, "console" = game console (PlayStation 5). Drives wording, seat icon and hero art.
export type TierKind = "pc" | "console";
// pending = waiting for the SMS code; awaiting_payment = (daypass only) phone verified, waiting for the payment.
// Both hold their capacity until payment_expires_at.
export type Status = "pending" | "awaiting_payment" | "confirmed" | "checked_in" | "completed" | "no_show" | "cancelled" | "expired";
export type Source = "online" | "phone";

export const STATUSES: { id: Status; label: string }[] = [
  { id: "pending", label: "در انتظار تأیید شماره" },
  { id: "awaiting_payment", label: "در انتظار پرداخت" },
  { id: "confirmed", label: "تأیید شده" },
  { id: "checked_in", label: "حاضر شد" },
  { id: "completed", label: "پایان یافته" },
  { id: "no_show", label: "عدم حضور" },
  { id: "cancelled", label: "لغو شده" },
  { id: "expired", label: "منقضی شده" },
];

export const SOURCE_LABELS: Record<Source, string> = { online: "آنلاین", phone: "تلفنی" };

export type SpecRow = { key: string; label: string; value: string };

// Colour schemes of the reserve page. The admin picks one per tier (the CSS variables themselves are not
// edited by hand).
export type ThemePresetId = "neon" | "ice" | "playstation";
export const THEME_PRESETS: Record<ThemePresetId, { label: string; theme: Record<string, string> }> = {
  neon: {
    label: "نئون صورتی (زمینه تیره)",
    // Neon pink / magenta dominant, cyan highlight, dark purple + near black background.
    theme: {
      "--glow": "rgba(255,0,127,0.34)",
      "--bg-mid": "#120A1F",
      "--bg-outer": "#0D0D12",
      "--fg": "#FFFFFF",
      "--fg-muted": "rgba(255,255,255,0.74)",
      "--panel-bg": "rgba(18,10,31,0.58)",
      "--panel-border": "rgba(255,255,255,0.16)",
      "--card-bg": "rgba(255,255,255,0.06)",
      "--accent": "#FF007F",
      "--accent-soft": "#FF1493",
      "--accent-2": "#00E5FF",
      "--accent-text": "#00FFFF",
      "--accent-fg": "#0D0D12",
      "--glyph": "#FFFFFF",
    },
  },
  ice: {
    label: "یخی؛ سفید و فیروزه‌ای (زمینه روشن)",
    // White / off-white dominant, mint + cyan accents, silver / light-grey depth. Dark text for contrast.
    theme: {
      "--glow": "rgba(0,229,255,0.40)",
      "--bg-mid": "#F8F9FA",
      "--bg-outer": "#E9ECEF",
      "--fg": "#0D0D12",
      "--fg-muted": "rgba(13,13,18,0.72)",
      "--panel-bg": "rgba(255,255,255,0.66)",
      "--panel-border": "#CED4DA",
      "--card-bg": "rgba(255,255,255,0.6)",
      "--accent": "#00E5FF",
      "--accent-soft": "#4DF0D6",
      "--accent-2": "#4DF0D6",
      "--accent-text": "#0D0D12",
      "--accent-fg": "#0D0D12",
      "--glyph": "#0D0D12",
    },
  },
  playstation: {
    label: "آبی پلی‌استیشن (زمینه تیره)",
    // Deep blue with white text and a PlayStation-blue accent (white text on #0070D1 is 4.9:1).
    theme: {
      "--glow": "rgba(0,112,209,0.46)",
      "--bg-mid": "#071A3A",
      "--bg-outer": "#02060F",
      "--fg": "#FFFFFF",
      "--fg-muted": "rgba(255,255,255,0.76)",
      "--panel-bg": "rgba(8,24,56,0.62)",
      "--panel-border": "rgba(255,255,255,0.18)",
      "--card-bg": "rgba(255,255,255,0.07)",
      "--accent": "#0070D1",
      "--accent-soft": "#2D8CFF",
      "--accent-2": "#5CC8FF",
      "--accent-text": "#7FD3FF",
      "--accent-fg": "#FFFFFF",
      "--glyph": "#FFFFFF",
    },
  },
};

export type Tier = {
  id: TierId;
  kind: TierKind;
  unitFa: string; // what one bookable unit is called ("سیستم" / "کنسول")
  unitPluralFa: string;
  nameEn: string; // may be empty
  nameFa: string;
  description: string;
  pricePerSeatHour: number; // toman, integer
  seats: number; // number of devices that can be booked at the same time
  specs: SpecRow[];
  themePreset: ThemePresetId;
  // CSS custom properties applied to the reserve page when this tier is selected (from themePreset).
  theme: Record<string, string>;
  active: boolean; // inactive tiers cannot be booked but old reservations still show them
  sortOrder: number;
};

export const UNITS: Record<TierKind, { unitFa: string; unitPluralFa: string }> = {
  pc: { unitFa: "سیستم", unitPluralFa: "سیستم‌ها" },
  console: { unitFa: "کنسول", unitPluralFa: "کنسول‌ها" },
};

export const DEFAULT_TIERS: Tier[] = [
  {
    id: "pc",
    kind: "pc",
    ...UNITS.pc,
    nameEn: "Gaming PC",
    nameFa: "سیستم گیمینگ",
    description: "اجرای روان و بدون افت فریم برای تمام عناوین محبوب",
    pricePerSeatHour: 140000,
    seats: 10,
    // General specs on purpose (the CPU brand and the graphics card are what matters to players).
    specs: [
      { key: "cpu", label: "پردازنده", value: "Intel Core" },
      { key: "gpu", label: "کارت گرافیک", value: "NVIDIA RTX 5060" },
      { key: "ram", label: "رم", value: "32GB DDR4" },
      { key: "storage", label: "حافظه", value: "NVMe SSD" },
      { key: "monitor", label: "مانیتور", value: "Gaming monitor 180Hz" },
      { key: "gear", label: "تجهیزات", value: "Mechanical keyboard, gaming mouse, headset" },
    ],
    themePreset: "neon",
    theme: THEME_PRESETS.neon.theme,
    active: true,
    sortOrder: 1,
  },
  {
    id: "ps5",
    kind: "console",
    ...UNITS.console,
    nameEn: "PS5",
    nameFa: "پلی‌استیشن ۵",
    description: "بازی روی کنسول PlayStation 5 با دسته DualSense",
    // PLACEHOLDERS: the owner has not given the number of consoles or the hourly price yet. Set them in the
    // dashboard (or NEXT_PUBLIC_PS5_SEATS / NEXT_PUBLIC_PS5_PRICE for the first `npm run migrate`).
    pricePerSeatHour: intEnv(process.env.NEXT_PUBLIC_PS5_PRICE, 150000),
    seats: intEnv(process.env.NEXT_PUBLIC_PS5_SEATS, 2),
    specs: [
      { key: "console", label: "کنسول", value: "PlayStation 5" },
      { key: "controller", label: "دسته", value: "DualSense" },
    ],
    themePreset: "playstation",
    theme: THEME_PRESETS.playstation.theme,
    active: true,
    sortOrder: 2,
  },
];

// ---------------------------------------------------------------------------
// Live tiers. The database is the truth: server code refreshes this registry from it
// (lib/storage/tierRegistry.ts) before handling a request, and pages hand the same data to the
// browser (components/TiersHydrator.tsx). It is updated IN PLACE, so every importer of TIERS sees
// the change. Before the first refresh (tests, scripts) it holds DEFAULT_TIERS.
// ---------------------------------------------------------------------------
const ALL_TIERS: Tier[] = [...DEFAULT_TIERS];
// The tiers customers can choose: active ones, in display order.
export const TIERS: Tier[] = DEFAULT_TIERS.filter((t) => t.active);

export function setTiers(next: Tier[]): void {
  const sorted = [...next].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  ALL_TIERS.splice(0, ALL_TIERS.length, ...sorted);
  TIERS.splice(0, TIERS.length, ...sorted.filter((t) => t.active));
}

// Every tier, including inactive ones (needed to display old reservations).
export const allTiers = (): Tier[] => ALL_TIERS;

// ---------------------------------------------------------------------------
// OTP / phone verification (server-side only)
// ---------------------------------------------------------------------------
export const OTP = {
  codeLength: 6,
  ttlMinutes: intEnv(process.env.OTP_TTL_MINUTES, 2),
  maxAttempts: 5, // wrong entries allowed per code; after that the pending reservation is expired
};

// ---------------------------------------------------------------------------
// Reservation verification (server-side only). There is no online payment: an online booking is
// created "pending" (capacity + serial held), the customer proves the phone number with an SMS
// code, and the booking becomes "confirmed". Without a successful verification it expires.
// ---------------------------------------------------------------------------
export const VERIFY = {
  // How long a "pending" (unverified) online reservation holds its capacity before the sweep
  // expires it. Must comfortably exceed OTP.ttlMinutes so the customer can request a new code.
  holdMinutes: intEnv(process.env.VERIFY_HOLD_MINUTES, 5),
};

export const getTier = (id: string): Tier => {
  const t = ALL_TIERS.find((x) => x.id === id);
  if (!t) throw new RangeError(`Unknown tier: ${id}`);
  return t;
};

// True for a tier customers can book now (active). Use isKnownTierId to also accept inactive ones.
export const isTierId = (v: unknown): v is TierId => typeof v === "string" && TIERS.some((t) => t.id === v);
export const isKnownTierId = (v: unknown): v is TierId => typeof v === "string" && ALL_TIERS.some((t) => t.id === v);
