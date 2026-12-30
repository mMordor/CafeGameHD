// The café menu. MENU holds the DEFAULT items (used to fill an empty database, see `npm run seed:gamenet`);
// the live items and prices are edited in the admin dashboard and read with buildMenu() below.
// Before: single source of truth for the café menu. Prices are integer toman (the brief gave thousands).
// "description" is optional and editable; leave it out rather than inventing ingredients.
export type MenuItem = { id: number | string; name: string; price: number; description?: string };
export type MenuCategory = {
  id: "cold" | "hot" | "food";
  navLabel: string;
  title: string;
  heroEn: string;
  tagline: string;
  items: MenuItem[];
  // CSS custom properties applied to the café page when this category is selected.
  theme: Record<string, string>;
};

export const MENU: MenuCategory[] = [
  {
    id: "cold",
    navLabel: "نوشیدنی سرد",
    title: "نوشیدنی‌های سرد",
    heroEn: "CHILL & REFRESH",
    tagline: "نوشیدنی‌های خنک برای وسط بازی",
    // Ice blue, mint, crisp white, deep slate typography.
    theme: {
      "--glow": "rgba(143,227,207,0.60)", "--bg-mid": "#E6F6FB", "--bg-outer": "#F7FEFF",
      "--fg": "#1E2B37", "--fg-muted": "rgba(30,43,55,0.74)",
      "--panel-bg": "rgba(255,255,255,0.66)", "--panel-border": "rgba(30,43,55,0.14)", "--card-bg": "rgba(255,255,255,0.72)",
      "--accent": "#8FE3CF", "--accent-soft": "#BDEFF7", "--accent-2": "#2BB7B0", "--accent-text": "#0F766E", "--accent-fg": "#1E2B37", "--glyph": "#1E2B37",
    },
    items: [
      { id: 1, name: "آیس لاته", price: 180000 },
      { id: 2, name: "آیس لاته طعم دار", price: 210000 },
      { id: 3, name: "آیس آمریکانو", price: 140000 },
      { id: 4, name: "آب طالبی", price: 140000 },
      { id: 5, name: "موهیتو", price: 170000 },
      { id: 6, name: "موهیتو طعم دار", price: 200000 },
      { id: 7, name: "شیر موز", price: 200000 },
      { id: 8, name: "انواع شیک", price: 350000 },
      { id: 9, name: "ترکیبی", price: 400000 },
    ],
  },
  {
    id: "hot",
    navLabel: "نوشیدنی گرم",
    title: "نوشیدنی‌های گرم",
    heroEn: "WARMTH IN EVERY SIP",
    tagline: "قهوه و چای برای ساعت‌های طولانی",
    // Espresso brown, cream and warm beige, dark-brown typography.
    theme: {
      "--glow": "rgba(217,190,156,0.70)", "--bg-mid": "#F6EBDD", "--bg-outer": "#E8D5BA",
      "--fg": "#2A170E", "--fg-muted": "rgba(42,23,14,0.76)",
      "--panel-bg": "rgba(251,244,234,0.7)", "--panel-border": "rgba(59,36,24,0.18)", "--card-bg": "rgba(251,244,234,0.78)",
      "--accent": "#3B2418", "--accent-soft": "#6B4630", "--accent-2": "#D9BE9C", "--accent-text": "#6B3F23", "--accent-fg": "#F6EBDD", "--glyph": "#3B2418",
    },
    items: [
      { id: 1, name: "چای", price: 50000 },
      { id: 2, name: "نبات", price: 20000 },
      { id: 3, name: "اسپرسو دوبل", price: 130000 },
      { id: 4, name: "لته", price: 180000 },
      { id: 5, name: "لته طعم دار", price: 210000 },
      { id: 6, name: "آمریکانو", price: 150000 },
      { id: 7, name: "آفاگاتو", price: 210000 },
      { id: 8, name: "شیرنارگیل", price: 180000 },
      { id: 9, name: "کارامل بیسکویت", price: 180000 },
      { id: 10, name: "کاپوچینو", price: 175000 },
      { id: 11, name: "چای ماسالا", price: 165000 },
      { id: 12, name: "چای کرک", price: 180000 },
    ],
  },
  {
    id: "food",
    navLabel: "غذا و تنقلات",
    title: "غذاها و تنقلات",
    heroEn: "CRAFTED BITES",
    tagline: "غذاهای سبک و تنقلات",
    // Warm terracotta, soft amber, dark charcoal typography.
    theme: {
      "--glow": "rgba(242,169,59,0.60)", "--bg-mid": "#FBE3B8", "--bg-outer": "#F2C27A",
      "--fg": "#2B2B2E", "--fg-muted": "rgba(43,43,46,0.78)",
      "--panel-bg": "rgba(255,243,218,0.7)", "--panel-border": "rgba(43,43,46,0.18)", "--card-bg": "rgba(255,243,218,0.8)",
      "--accent": "#A8402B", "--accent-soft": "#C8553D", "--accent-2": "#F2A93B", "--accent-text": "#A8402B", "--accent-fg": "#FFF6E8", "--glyph": "#2B2B2E",
    },
    items: [
      { id: 1, name: "اسنک", price: 150000 },
      { id: 2, name: "املت", price: 380000 },
      { id: 3, name: " املت با سوسیس", price: 230000 },
      { id: 4, name: "سیب زمینی", price: 200000 },
      { id: 5, name: "سیب با پنیر", price: 300000 },
      { id: 6, name: "سیب ویژه", price: 400000 },
      { id: 7, name: "چیپس ویژه", price: 380000 },
      { id: 8, name: "سیب تخم مرغ", price: 285000 },
      { id: 9, name: "سیب سوسیس", price: 285000 },
      { id: 10, name: "ظرف ناگت", price: 200000 },
      { id: 11, name: "نودل", price: 100000 },
      { id: 12, name: "نودل ویژه", price: 135000 },
      { id: 13, name: "لقمه دهه 60", price: 140000 },
      { id: 14, name: "لقمه ناگت", price: 140000 },
      { id: 15, name: "لقمه نوتلا", price: 100000 },
      { id: 16, name: "تیرامیسو (چای رایگان)", price: 200000 },
    ],
  },
];

// A menu item as stored in the database (table cafe_items).
export type MenuRow = { id: string; category: string; name: string; price: number; description: string };

// Page data: the fixed categories (titles, themes) filled with the live items. Categories without
// any item are left out, so the page never shows an empty tab.
export function buildMenu(rows: MenuRow[]): MenuCategory[] {
  return MENU.map((c) => ({
    ...c,
    items: rows
      .filter((r) => r.category === c.id)
      .map((r) => ({ id: r.id, name: r.name, price: r.price, ...(r.description ? { description: r.description } : {}) })),
  })).filter((c) => c.items.length > 0);
}
