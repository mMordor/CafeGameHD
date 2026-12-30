import test from "node:test";
import assert from "node:assert/strict";
import { MENU } from "../lib/menu";
import { formatToman } from "../lib/format";

test("menu: item counts, integer toman prices, unique ids, and the figures from the brief (x1000)", () => {
  assert.deepEqual(MENU.map((c) => c.items.length), [9, 12, 16]);
  // ids number the items inside each category (the café page renders one category at a time),
  // so they must be unique per category, not across the whole menu.
  for (const c of MENU) {
    const ids = c.items.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length, c.id);
  }
  for (const c of MENU) for (const i of c.items) assert.ok(Number.isInteger(i.price) && i.price >= 1000, i.name);
  const price = (name: string) => MENU.flatMap((c) => c.items).find((i) => i.name === name)!.price;
  assert.equal(price("آیس لاته"), 180000);
  assert.equal(price("انواع شیک"), 350000);
  assert.equal(price("آفاگاتو"), 210000);
  assert.equal(price("سیب سوسیس"), 285000);
  assert.equal(price("نودل"), 100000);
  assert.equal(formatToman(price("سیب سوسیس")), "۲۸۵٬۰۰۰ تومان");
  assert.deepEqual(MENU.map((c) => c.heroEn), ["CHILL & REFRESH", "WARMTH IN EVERY SIP", "CRAFTED BITES"]);
});
