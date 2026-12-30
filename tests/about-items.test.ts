import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { about_items, buildAboutItems } from "../lib/aboutItems";
import { DEFAULT_TIERS } from "../lib/config";
import { focus } from "../lib/arc";

const pub = (p: string) => path.join(import.meta.dirname, "..", "public", p);

test("about_items: every item has exactly { id, title, desc, img_small, img_big } with the right types", () => {
  assert.ok(about_items.length >= 3);
  for (const it of about_items) {
    assert.deepEqual(Object.keys(it).sort(), ["desc", "id", "img_big", "img_small", "title"]);
    assert.equal(typeof it.id, "number");
    for (const k of ["title", "desc", "img_small", "img_big"] as const) {
      assert.equal(typeof it[k], "string");
      assert.ok(it[k].trim().length > 0, `${it.id}.${k} is empty`);
    }
  }
  const ids = about_items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length); // unique ids
});

test("about_items: both images of every item exist on disk, and the big one is not smaller than the small one", () => {
  for (const it of about_items) {
    assert.match(it.img_small, /^\/images\//);
    assert.match(it.img_big, /^\/images\//);
    assert.ok(existsSync(pub(it.img_small)), it.img_small);
    assert.ok(existsSync(pub(it.img_big)), it.img_big);
    assert.ok(statSync(pub(it.img_big)).size >= statSync(pub(it.img_small)).size, `${it.id}: big < small`);
  }
});

test("about_items: descriptions come from the tiers / menu they are built from (no invented facts)", () => {
  const d = (id: number) => about_items.find((i) => i.id === id)!.desc;
  assert.equal(about_items.length, 3, "PC, console, hot drinks");
  assert.match(d(1), /Intel Core/);
  assert.match(d(1), /RTX 5060/);
  assert.match(d(1), /ظرفیت ۱۰ سیستم/);
  assert.match(d(2), /PlayStation 5/);
  assert.match(d(3), /آفاگاتو/);
  assert.equal(about_items[0].title, "سیستم گیمینگ");
});

test("buildAboutItems follows the tiers the admin defines", () => {
  const pc = DEFAULT_TIERS[0];
  const items = buildAboutItems(
    [{ ...pc, nameFa: "اقتصادی", seats: 4, specs: [{ key: "gpu", label: "کارت گرافیک", value: "GTX 1660" }] }, { ...pc, id: "vip", nameFa: "وی‌آی‌پی", seats: 3 }, { ...DEFAULT_TIERS[1], active: false }],
    []
  );
  assert.equal(items.length, 2, "inactive tiers and an empty hot-drinks list add nothing");
  assert.match(items[0].desc, /GTX 1660/);
  assert.match(items[0].desc, /ظرفیت ۴ سیستم/);
  assert.deepEqual(items.map((i) => i.img_small), ["/images/about/1small.jpg", "/images/about/2small.jpg"]);
  assert.deepEqual(items.map((i) => i.id), [1, 2]);
});

test("focus(): 1 at the center, 0 one step away, smooth and symmetric in between", () => {
  assert.equal(focus(0), 1);
  assert.equal(focus(1), 0);
  assert.equal(focus(-1), 0);
  assert.equal(focus(3), 0);
  assert.equal(focus(0.3), focus(-0.3));
  assert.ok(focus(0.2) > focus(0.5) && focus(0.5) > focus(0.8));
  assert.ok(Math.abs(focus(0.5) - 0.5) < 1e-9); // smoothstep midpoint
});
