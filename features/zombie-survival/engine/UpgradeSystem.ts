// Turns the list of items bought for the next wave into player stats, and decides which purchases are allowed.
// Pure functions, no game state: GameManager owns the wallet and the health and calls these.
import { SHOP_ITEMS, STAT_LIMITS } from "./ShopConfig";
import type { Effect, ShopItem, StatId } from "./ShopConfig";

export type StatBlock = {
  moveSpeed: number; // multiplier
  fireRate: number; // multiplier
  reloadTime: number; // multiplier (lower = faster)
  damage: number; // multiplier
  coinGain: number; // multiplier
  damageTaken: number; // multiplier (lower = tougher)
  maxHealthBonus: number; // extra maximum health points
};

export const neutralStats = (): StatBlock => ({
  moveSpeed: 1, fireRate: 1, reloadTime: 1, damage: 1, coinGain: 1, damageTaken: 1, maxHealthBonus: 0,
});

const BY_ID = new Map<string, ShopItem>(SHOP_ITEMS.map((i) => [i.id, i]));
export const getItem = (id: string): ShopItem | undefined => BY_ID.get(id);

const clamp = (v: number, stat: StatId) => Math.min(STAT_LIMITS[stat].max, Math.max(STAT_LIMITS[stat].min, v));

// Stacking rules:
//  1. every "mul" effect on a stat multiplies together, every "add" effect sums;
//  2. the result is then clamped to STAT_LIMITS for that stat;
//  3. unknown ids are ignored (a stale id can never crash the game).
export function computeStats(purchased: readonly string[]): StatBlock {
  const mul: Record<StatId, number> = { moveSpeed: 1, fireRate: 1, reloadTime: 1, damage: 1, coinGain: 1, damageTaken: 1, maxHealth: 1 };
  let healthAdd = 0;
  for (const id of purchased) {
    for (const e of getItem(id)?.effects ?? []) {
      if (e.type !== "stat") continue;
      if (e.stat === "maxHealth") healthAdd += e.op === "add" ? e.value : 0;
      else if (e.op === "mul") mul[e.stat] *= e.value;
    }
  }
  return {
    moveSpeed: clamp(mul.moveSpeed, "moveSpeed"),
    fireRate: clamp(mul.fireRate, "fireRate"),
    reloadTime: clamp(mul.reloadTime, "reloadTime"),
    damage: clamp(mul.damage, "damage"),
    coinGain: clamp(mul.coinGain, "coinGain"),
    damageTaken: clamp(mul.damageTaken, "damageTaken"),
    maxHealthBonus: clamp(healthAdd, "maxHealth"),
  };
}

export const hasEffect = (item: ShopItem, type: Effect["type"]): boolean => item.effects.some((e) => e.type === type);

// Items that ONLY heal are consumed on the spot, so they can be bought again; everything else lasts for the next
// wave and can be bought once per shop visit (this is what stops unlimited stacking of the same effect).
export const isInstantOnly = (item: ShopItem): boolean => item.effects.every((e) => e.type === "heal");

export type PurchaseDenied = "notInShop" | "unknown" | "owned" | "insufficient" | "healthFull" | "revivalOwned";
export type PurchaseCheck = { ok: true } | { ok: false; reason: PurchaseDenied };

export const DENIED_FA: Record<PurchaseDenied, string> = {
  notInShop: "فروشگاه فقط بین موج‌ها باز است.",
  unknown: "این محصول وجود ندارد.",
  owned: "این مورد را قبلاً برای موج بعد خریده‌اید.",
  insufficient: "سکهٔ کافی ندارید.",
  healthFull: "جان شما کامل است.",
  revivalOwned: "هنوز یک زنده‌شدن دوباره آماده دارید.",
};

// `healthIsFull`/`coins`/`purchased` come from the game state. Pure so every rule is testable on its own.
export function checkPurchase(
  itemId: string,
  state: { inShop: boolean; coins: number; healthIsFull: boolean; purchased: readonly string[]; revivalReady: boolean }
): PurchaseCheck {
  if (!state.inShop) return { ok: false, reason: "notInShop" };
  const item = getItem(itemId);
  if (!item) return { ok: false, reason: "unknown" };
  if (hasEffect(item, "revival") && state.revivalReady) return { ok: false, reason: "revivalOwned" };
  if (!isInstantOnly(item) && state.purchased.includes(itemId)) return { ok: false, reason: "owned" };
  if (isInstantOnly(item) && state.healthIsFull) return { ok: false, reason: "healthFull" };
  if (state.coins < item.price) return { ok: false, reason: "insufficient" };
  return { ok: true };
}
