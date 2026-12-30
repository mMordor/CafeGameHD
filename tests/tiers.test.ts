// Pure tests (no database): tier validation, media helpers and the café menu builder.
import "./helpers/testTiers";
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TIERS, THEME_PRESETS, UNITS, getTier, isKnownTierId, isTierId, setTiers, TIERS, allTiers } from "../lib/config";
import { MEDIA_CHUNK_BYTES, chunkCount, expectedChunkSize, mediaUrl, parseMediaFile, parseRange, sniffMedia } from "../lib/media";
import { MENU, buildMenu } from "../lib/menu";
import { mediaReferences } from "../lib/gamenet/resources";
import { newTierId, parseTierInput, specKey, tierFromRow } from "../lib/tiers";
import { TEST_TIERS } from "./helpers/testTiers";

const good = { nameFa: "سیستم ویژه", nameEn: "Elite PC", kind: "pc", pricePerSeatHour: "۱۶۰,۰۰۰", seats: "۸", specs: [{ label: "کارت گرافیک", value: "RTX 5060" }, { label: "", value: "" }] };

test("tier input: create needs name, kind, price, seats; Persian digits and separators are understood", () => {
  const r = parseTierInput(good, "create");
  assert.ok(r.ok);
  assert.equal(r.value.pricePerSeatHour, 160000);
  assert.equal(r.value.seats, 8);
  assert.equal(r.value.active, true);
  assert.equal(r.value.themePreset, "neon");
  assert.equal(r.value.description, "");
  assert.deepEqual(r.value.specs, [{ key: "gpu", label: "کارت گرافیک", value: "RTX 5060" }], "blank rows dropped, known labels get stable keys");
  const con = parseTierInput({ ...good, kind: "console" }, "create");
  assert.ok(con.ok && con.value.themePreset === "playstation");

  const bad = (over: Record<string, unknown>, field: string) => {
    const x = parseTierInput({ ...good, ...over }, "create");
    assert.ok(!x.ok && x.field === field, JSON.stringify(over));
  };
  bad({ nameFa: " " }, "nameFa");
  bad({ kind: "tablet" }, "kind");
  bad({ pricePerSeatHour: -5 }, "pricePerSeatHour");
  bad({ pricePerSeatHour: "abc" }, "pricePerSeatHour");
  bad({ pricePerSeatHour: 1.5 }, "pricePerSeatHour");
  bad({ seats: 501 }, "seats");
  bad({ seats: "" }, "seats");
  bad({ themePreset: "red" }, "themePreset");
  bad({ specs: "x" }, "specs");
  bad({ specs: [{ label: "فقط عنوان", value: "" }] }, "specs");
  bad({ specs: Array.from({ length: 21 }, (_, i) => ({ label: `a${i}`, value: "b" })) }, "specs");
  assert.ok(parseTierInput({ ...good, seats: 0 }, "create").ok, "0 devices is allowed (temporarily unavailable)");
});

test("tier input: update validates only what is sent; control characters are stripped", () => {
  const r = parseTierInput({ pricePerSeatHour: 150000 }, "update");
  assert.ok(r.ok);
  assert.deepEqual(r.value, { pricePerSeatHour: 150000 });
  assert.ok(parseTierInput({}, "update").ok);
  assert.ok(!parseTierInput({ active: "no" }, "update").ok);
  const n = parseTierInput({ nameFa: "علی\u202E  پی‌سی" }, "update");
  assert.ok(n.ok && n.value.nameFa === "علی پی‌سی");
  // ids and units can never be set by the client
  const sneaky = parseTierInput({ id: "evil", unitFa: "x", sortOrder: 1 }, "update");
  assert.ok(sneaky.ok && Object.keys(sneaky.value).length === 0);
});

test("tier ids: a unique slug of the English name", () => {
  assert.equal(newTierId("Elite PC!", new Set()), "elite-pc");
  assert.equal(newTierId("Elite PC", new Set(["elite-pc"])), "elite-pc-2");
  assert.equal(newTierId("", new Set()), "tier");
  assert.equal(newTierId("سیستم", new Set()), "tier");
  assert.equal(specKey("پردازنده", 0), "cpu");
  assert.equal(specKey("چیز دیگر", 3), "spec4");
});

test("registry: TIERS holds the bookable (active) tiers, getTier also knows inactive ones", () => {
  try {
    const pc = DEFAULT_TIERS[0];
    setTiers([{ ...pc, id: "b", sortOrder: 2 }, { ...pc, id: "a", sortOrder: 1 }, { ...pc, id: "off", active: false, sortOrder: 3 }]);
    assert.deepEqual(TIERS.map((t) => t.id), ["a", "b"]);
    assert.equal(isTierId("off"), false);
    assert.equal(isKnownTierId("off"), true);
    assert.equal(getTier("off").active, false);
    assert.equal(allTiers().length, 3);
    assert.throws(() => getTier("nope"));
  } finally {
    setTiers(TEST_TIERS);
  }
  const row = { id: "x", kind: "console" as const, nameFa: "ک", nameEn: "", ...UNITS.console, description: "", pricePerSeatHour: 1, seats: 1, specs: [], themePreset: "playstation" as const, active: true, sortOrder: 1 };
  assert.deepEqual(tierFromRow(row).theme, THEME_PRESETS.playstation.theme);
  assert.equal(tierFromRow({ ...row, themePreset: "gone" as never }).themePreset, "neon", "an unknown preset falls back");
});

test("media: file kind comes from the content, never from the name", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const mp4 = Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const avif = Uint8Array.from([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]);
  const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);
  const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
  assert.deepEqual(sniffMedia(png), { kind: "image", mime: "image/png", ext: "png" });
  assert.equal(sniffMedia(jpg)?.mime, "image/jpeg");
  assert.equal(sniffMedia(webp)?.mime, "image/webp");
  assert.equal(sniffMedia(avif)?.kind, "image");
  assert.deepEqual(sniffMedia(mp4), { kind: "video", mime: "video/mp4", ext: "mp4" });
  assert.equal(sniffMedia(webm)?.mime, "video/webm");
  const enc = (s: string) => new TextEncoder().encode(s.padEnd(32, " "));
  assert.equal(sniffMedia(enc("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")), null, "SVG is refused");
  assert.equal(sniffMedia(enc("<html><script>alert(1)</script></html>")), null);
  assert.equal(sniffMedia(enc("MZ executable")), null);
  assert.equal(sniffMedia(new Uint8Array(4)), null, "too short");
});

test("media: chunk arithmetic, addresses and Range parsing", () => {
  const C = MEDIA_CHUNK_BYTES;
  assert.equal(chunkCount(1), 1);
  assert.equal(chunkCount(C), 1);
  assert.equal(chunkCount(C + 1), 2);
  assert.equal(expectedChunkSize(C + 5, 0), C);
  assert.equal(expectedChunkSize(C + 5, 1), 5);
  assert.equal(expectedChunkSize(C, 0), C);
  assert.equal(expectedChunkSize(100, 0), 100);

  const id = "0b9a1f0e-1c5d-4e8a-9a55-3b1f2d6c7e11";
  assert.equal(mediaUrl(id, "mp4"), `/api/media/${id}.mp4`);
  assert.equal(parseMediaFile(`${id}.mp4`), id);
  assert.equal(parseMediaFile(`${id.toUpperCase()}.jpg`), id);
  for (const bad of [id, `${id}.`, `${id}.mp4/../x`, `../${id}.mp4`, "x.mp4", `${id}.verylongext`]) assert.equal(parseMediaFile(bad), null, bad);

  assert.deepEqual(parseRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=900-", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=10-5000", 1000), { start: 10, end: 999 }, "end is clamped");
  for (const bad of ["bytes=1000-", "bytes=5-2", "bytes=-0", "bytes=", "items=0-1", "bytes=0-1,5-6", "garbage"]) assert.equal(parseRange(bad, 1000), null, bad);
});

test("media clean-up looks at every column that can hold an uploaded file", () => {
  const refs = mediaReferences().map((r) => `${r.table}.${r.column}`).sort();
  for (const expected of ["gamenet_slides.video_url", "gamenet_slides.poster_url", "gamenet_games.image_url", "gamenet_games.video_url", "gamenet_videos.source_url", "gamenet_videos.embed_url", "gamenet_videos.thumbnail_url"]) {
    assert.ok(refs.includes(expected), expected);
  }
});

test("café menu: live items fill the fixed categories; empty categories are left out", () => {
  const rows = [
    { id: "a", category: "hot", name: "چای", price: 50000, description: "" },
    { id: "b", category: "hot", name: "قهوه", price: 90000, description: "ترک" },
    { id: "c", category: "food", name: "پیتزا", price: 300000, description: "" },
  ];
  const menu = buildMenu(rows);
  assert.deepEqual(menu.map((c) => c.id), ["hot", "food"], "cold has no items, so it is hidden");
  assert.deepEqual(menu[0].items, [{ id: "a", name: "چای", price: 50000 }, { id: "b", name: "قهوه", price: 90000, description: "ترک" }]);
  assert.equal(menu[0].title, MENU.find((c) => c.id === "hot")!.title, "titles and themes stay in code");
  assert.deepEqual(buildMenu([]), []);
  assert.equal(buildMenu([{ id: "z", category: "unknown", name: "x", price: 1, description: "" }]).length, 0);
});
