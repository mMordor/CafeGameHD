// The Cafe shop catalogue: every item, price and effect is DATA here. Adding or tuning an item means editing this
// file only; nothing in the combat code or the shop UI hard-codes an item. Prices are in coins and are a first
// balancing guess to be adjusted after playtesting.

export type StatId = "moveSpeed" | "fireRate" | "reloadTime" | "damage" | "coinGain" | "damageTaken" | "maxHealth";

export type Effect =
  // multiplies (mul) or adds to (add) a player stat until the end of the NEXT wave
  | { type: "stat"; stat: StatId; op: "mul" | "add"; value: number }
  // immediate healing: a share of the maximum health, or of the health currently missing
  | { type: "heal"; basis: "max" | "missing"; fraction: number }
  // one revival after death, if it is still unused when the player dies during the next wave
  | { type: "revival" };

export type ShopCategoryId = "cold" | "hot" | "food";

export type ShopItem = {
  id: string;
  category: ShopCategoryId;
  nameFa: string;
  descriptionFa: string;
  price: number;
  effects: readonly Effect[];
};

export const SHOP_CATEGORIES: readonly { id: ShopCategoryId; nameFa: string }[] = [
  { id: "cold", nameFa: "نوشیدنی‌های سرد" },
  { id: "hot", nameFa: "نوشیدنی‌های گرم" },
  { id: "food", nameFa: "غذا" },
];

export const SHOP_ITEMS: readonly ShopItem[] = [
  // ---- cold drinks ----
  { id: "ice-latte", category: "cold", nameFa: "آیس لته", price: 80,
    descriptionFa: "سرعت حرکت ۱۵٪ بیشتر در موج بعد",
    effects: [{ type: "stat", stat: "moveSpeed", op: "mul", value: 1.15 }] },
  { id: "cantaloupe-juice", category: "cold", nameFa: "آب طالبی", price: 60,
    descriptionFa: "۳۵٪ از حداکثر جان را همین الان برمی‌گرداند",
    effects: [{ type: "heal", basis: "max", fraction: 0.35 }] },
  { id: "mojito", category: "cold", nameFa: "موهیتو", price: 100,
    descriptionFa: "زمان پر کردن خشاب ۲۰٪ کمتر در موج بعد",
    effects: [{ type: "stat", stat: "reloadTime", op: "mul", value: 0.8 }] },
  { id: "nutella-shake", category: "cold", nameFa: "شیک نوتلا", price: 150,
    descriptionFa: "آسیب سلاح ۲۰٪ بیشتر در موج بعد",
    effects: [{ type: "stat", stat: "damage", op: "mul", value: 1.2 }] },

  // ---- hot drinks ----
  { id: "cappuccino", category: "hot", nameFa: "کاپوچینو", price: 120,
    descriptionFa: "سرعت شلیک ۱۵٪ بیشتر در موج بعد",
    effects: [{ type: "stat", stat: "fireRate", op: "mul", value: 1.15 }] },
  { id: "espresso", category: "hot", nameFa: "اسپرسو", price: 140,
    descriptionFa: "سرعت حرکت و سرعت شلیک هر کدام ۱۰٪ بیشتر در موج بعد",
    effects: [
      { type: "stat", stat: "moveSpeed", op: "mul", value: 1.1 },
      { type: "stat", stat: "fireRate", op: "mul", value: 1.1 },
    ] },
  { id: "latte", category: "hot", nameFa: "لته", price: 120,
    descriptionFa: "۲۵ واحد حداکثر جان بیشتر در موج بعد",
    effects: [{ type: "stat", stat: "maxHealth", op: "add", value: 25 }] },
  { id: "affogato", category: "hot", nameFa: "آفاگاتو", price: 180,
    descriptionFa: "سکهٔ کشتن زامبی‌ها ۲۵٪ بیشتر در موج بعد",
    effects: [{ type: "stat", stat: "coinGain", op: "mul", value: 1.25 }] },

  // ---- food ----
  { id: "snack", category: "food", nameFa: "اسنک", price: 100,
    descriptionFa: "نیمی از جانِ از دست‌رفته را همین الان برمی‌گرداند",
    effects: [{ type: "heal", basis: "missing", fraction: 0.5 }] },
  { id: "noodle", category: "food", nameFa: "نودل", price: 220,
    descriptionFa: "۵۰ واحد حداکثر جان بیشتر در موج بعد",
    effects: [{ type: "stat", stat: "maxHealth", op: "add", value: 50 }] },
  { id: "special-fries", category: "food", nameFa: "سیب‌زمینی ویژه", price: 200,
    descriptionFa: "۲۰٪ آسیب کمتر از زامبی‌ها در موج بعد",
    effects: [{ type: "stat", stat: "damageTaken", op: "mul", value: 0.8 }] },
  { id: "sixties-wrap", category: "food", nameFa: "لقمهٔ دههٔ ۶۰", price: 300,
    descriptionFa: "یک بار زنده‌شدن دوباره پس از مرگ در موج بعد",
    effects: [{ type: "revival" }] },
];

// Stacking rules (see UpgradeSystem): different items that change the same stat multiply/add together, but the
// result can never pass these limits, so no combination of purchases breaks the game.
export const STAT_LIMITS: Record<StatId, { min: number; max: number }> = {
  moveSpeed: { min: 1, max: 1.3 },
  fireRate: { min: 1, max: 1.35 },
  reloadTime: { min: 0.6, max: 1 },
  damage: { min: 1, max: 1.4 },
  coinGain: { min: 1, max: 1.5 },
  damageTaken: { min: 0.6, max: 1 },
  maxHealth: { min: 0, max: 75 }, // extra health points on top of the base
};

export const REVIVAL = {
  healthFraction: 0.5, // health restored on revival, as a share of the maximum
  invulnerableSeconds: 2.5, // protection right after reviving, so the zombies around cannot finish the player at once
} as const;
