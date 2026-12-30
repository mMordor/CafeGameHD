// End-to-end tests (real route handlers, real PostgreSQL via TEST_DATABASE_URL) of the dashboard features that
// manage the site: tiers (kinds of devices, prices, number of devices), uploaded files and the café menu.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

process.env.AUTH_SECRET = "z".repeat(40);
process.env.ADMIN_USERNAME = "boss";
process.env.ADMIN_PASSWORD = "boss-pass-1";
process.env.MANAGER_USERNAME = "mgr";
process.env.MANAGER_PASSWORD = "mgr-pass-1";
delete process.env.NODE_ENV;
delete process.env.TRUST_PROXY;

const { initTestDb, cleanDb, cleanContent, db } = await import("./helpers");
await initTestDb();

const login = await import("../app/api/admin/login/route");
const tiersRoute = await import("../app/api/admin/tiers/route");
const tierRoute = await import("../app/api/admin/tiers/[id]/route");
const staffBooking = await import("../app/api/admin/reservations/route");
const pubReservations = await import("../app/api/reservations/route");
const mediaInit = await import("../app/api/admin/media/route");
const mediaChunk = await import("../app/api/admin/media/[id]/chunks/[index]/route");
const mediaComplete = await import("../app/api/admin/media/[id]/complete/route");
const mediaPrune = await import("../app/api/admin/media/prune/route");
const mediaServe = await import("../app/api/media/[file]/route");
const content = await import("../app/api/admin/gamenet/[resource]/route");
const contentItem = await import("../app/api/admin/gamenet/[resource]/[id]/route");
const reorder = await import("../app/api/admin/gamenet/[resource]/reorder/route");
const { getMenu } = await import("../lib/cafeMenu");
const { MEDIA_CHUNK_BYTES, chunkCount } = await import("../lib/media");
const { businessNow, isoAddDays } = await import("../lib/time");
const { resetAll } = await import("../lib/rateLimit");

const today = businessNow().date;
const day = (n: number) => isoAddDays(today, n);
const req = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", origin: "http://localhost", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Response) => res.json() as Promise<any>;
async function signIn(user: string, pass: string): Promise<string> {
  const res = await login.POST(req("POST", "/api/admin/login", { username: user, password: pass }));
  return (res.headers.get("set-cookie") as string).split(";")[0];
}

test.beforeEach(async () => {
  await cleanDb();
  await cleanContent();
  resetAll();
});

// ------------------------------------------------------------------------------------------ tiers

const tierReq = (cookie: string | undefined, method: string, body?: unknown, id?: string) => {
  const headers = cookie ? { cookie } : {};
  if (!id) return method === "GET" ? tiersRoute.GET(req("GET", "/x", undefined, headers)) : tiersRoute.POST(req("POST", "/x", body, headers));
  const ctx = { params: { id } };
  return method === "DELETE" ? tierRoute.DELETE(req("DELETE", "/x", undefined, headers), ctx) : tierRoute.PATCH(req("PATCH", "/x", body, headers), ctx);
};
const staffBook = (cookie: string, over: Record<string, unknown>) =>
  staffBooking.POST(req("POST", "/api/admin/reservations", { seatCount: 1, date: day(5), startHour: 18, hours: 1, name: "مشتری تلفنی", phone: "", note: "", ...over }, { cookie }));

test("tiers API: admin only, with validation", async () => {
  assert.equal((await tierReq(undefined, "GET")).status, 401);
  const mgr = await signIn("mgr", "mgr-pass-1");
  assert.equal((await tierReq(mgr, "GET")).status, 403);
  assert.equal((await tierReq(mgr, "POST", { nameFa: "x", kind: "pc", pricePerSeatHour: 1, seats: 1 })).status, 403);
  const admin = await signIn("boss", "boss-pass-1");

  const list = (await json(await tierReq(admin, "GET"))).tiers;
  assert.deepEqual(list.map((t: any) => t.id).sort(), ["pc", "ps5", "pro", "standard"].sort());
  const pc = list.find((t: any) => t.id === "pc");
  assert.equal(pc.nameFa, "سیستم گیمینگ");
  assert.equal(pc.kind, "pc");
  assert.equal(typeof pc.pricePerSeatHour, "number");
  assert.ok(pc.specs.some((s: any) => s.key === "gpu"));

  const bad = await tierReq(admin, "POST", { nameFa: "", kind: "pc", pricePerSeatHour: 100, seats: 1 });
  assert.equal(bad.status, 400);
  assert.equal((await json(bad)).field, "nameFa");
  assert.equal((await tierReq(admin, "PATCH", { pricePerSeatHour: -1 }, "pc")).status, 400);
  assert.equal((await tierReq(admin, "PATCH", {}, "pc")).status, 400);
  assert.equal((await tierReq(admin, "PATCH", { seats: 3 }, "nope")).status, 404);
  assert.equal((await tierReq(admin, "DELETE", undefined, "nope")).status, 404);
});

test("a new tier is bookable with its own price and number of devices; edits only affect new bookings", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const created = await tierReq(admin, "POST", {
    nameFa: "اتاق ویژه", nameEn: "VIP Room", kind: "pc", pricePerSeatHour: "۲۰۰٬۰۰۰", seats: 2,
    specs: [{ label: "کارت گرافیک", value: "RTX 5060" }], description: "اتاق دو نفره",
  });
  assert.equal(created.status, 201);
  const tier = (await json(created)).tier;
  assert.equal(tier.id, "vip-room");
  assert.equal(tier.unitFa, "سیستم");
  assert.equal(tier.pricePerSeatHour, 200000);

  // public availability knows the new capacity at once
  const avail = await pubReservations.GET(req("GET", `/api/reservations?date=${day(5)}&tier=vip-room`));
  assert.equal(avail.status, 200);
  assert.equal((await json(avail)).capacity, 2);

  const first = await staffBook(admin, { tier: "vip-room", seatCount: 2, startHour: 18 });
  assert.equal(first.status, 201);
  const r1 = (await json(first)).reservation;
  assert.equal(r1.total, 200000 * 2 * 1);
  assert.equal((await staffBook(admin, { tier: "vip-room", seatCount: 1, startHour: 18 })).status, 409, "both devices are taken at that hour");
  assert.equal((await staffBook(admin, { tier: "vip-room", seatCount: 3, startHour: 20 })).status, 400, "more than the number of devices");

  // more devices and a new price: new bookings use them, the old booking keeps its price
  assert.equal((await tierReq(admin, "PATCH", { seats: 3, pricePerSeatHour: 250000 }, "vip-room")).status, 200);
  const second = await staffBook(admin, { tier: "vip-room", seatCount: 3, startHour: 20 });
  assert.equal(second.status, 201);
  assert.equal((await json(second)).reservation.total, 250000 * 3);
  const pool = await db();
  const { rows } = await pool.query("SELECT price_per_seat_hour FROM reservations WHERE id = $1", [r1.id]);
  assert.equal(Number(rows[0].price_per_seat_hour), 200000, "the first booking is not repriced");
  assert.equal((await json(await pubReservations.GET(req("GET", `/api/reservations?date=${day(5)}&tier=vip-room`)))).capacity, 3);
});

test("a deactivated tier cannot be booked; used tiers cannot be deleted; one tier always stays active", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const t = (await json(await tierReq(admin, "POST", { nameFa: "موقت", nameEn: "Temp", kind: "console", pricePerSeatHour: 100000, seats: 1 }))).tier;
  assert.equal(t.kind, "console");
  assert.equal(t.unitFa, "کنسول");
  assert.equal(t.themePreset, "playstation");
  assert.equal((await staffBook(admin, { tier: t.id, startHour: 18 })).status, 201);

  assert.equal((await tierReq(admin, "DELETE", undefined, t.id)).status, 409, "has a reservation: deactivate instead");
  assert.equal((await tierReq(admin, "PATCH", { active: false }, t.id)).status, 200);
  assert.equal((await pubReservations.GET(req("GET", `/api/reservations?date=${day(5)}&tier=${t.id}`))).status, 400, "gone from public booking");
  assert.equal((await staffBook(admin, { tier: t.id, startHour: 20 })).status, 400);
  const listed = (await json(await tierReq(admin, "GET"))).tiers.find((x: any) => x.id === t.id);
  assert.equal(listed.active, false);
  assert.equal(listed.inUse, true);

  const unused = (await json(await tierReq(admin, "POST", { nameFa: "حذفی", kind: "pc", pricePerSeatHour: 1000, seats: 1 }))).tier;
  assert.equal((await tierReq(admin, "DELETE", undefined, unused.id)).status, 200);
  assert.equal((await tierReq(admin, "PATCH", { seats: 1 }, unused.id)).status, 404);

  // deactivate everything but one: the last active tier is protected
  const all = (await json(await tierReq(admin, "GET"))).tiers.filter((x: any) => x.active);
  for (const x of all.slice(0, -1)) assert.equal((await tierReq(admin, "PATCH", { active: false }, x.id)).status, 200);
  const last = all[all.length - 1];
  assert.equal((await tierReq(admin, "PATCH", { active: false }, last.id)).status, 409);
  assert.equal((await tierReq(admin, "DELETE", undefined, last.id)).status, 409);
});

// ------------------------------------------------------------------------------------------ media

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MP4_HEAD = [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d];
function fakeFile(head: number[], size: number): Buffer {
  const b = Buffer.alloc(size);
  for (let i = head.length; i < size; i++) b[i] = (i * 31 + 7) & 0xff; // a repeatable pattern
  Buffer.from(head).copy(b);
  return b;
}
const put = (cookie: string, id: string, index: number, data: Buffer) =>
  mediaChunk.PUT(
    new Request("http://localhost/x", { method: "PUT", headers: { cookie, origin: "http://localhost", "content-type": "application/octet-stream" }, body: data }),
    { params: { id, index: String(index) } }
  );
const init = (cookie: string | undefined, filename: string, size: number) =>
  mediaInit.POST(req("POST", "/api/admin/media", { filename, size }, cookie ? { cookie } : {}));
const serve = (file: string, headers: Record<string, string> = {}, method = "GET") =>
  (method === "HEAD" ? mediaServe.HEAD : mediaServe.GET)(new Request(`http://localhost/api/media/${file}`, { method, headers }), { params: { file } });

async function upload(cookie: string, bytes: Buffer, filename = "file.bin") {
  const start = await init(cookie, filename, bytes.length);
  assert.equal(start.status, 201, await start.clone().text());
  const { id, chunkSize, chunks } = await json(start);
  assert.equal(chunkSize, MEDIA_CHUNK_BYTES);
  assert.equal(chunks, chunkCount(bytes.length));
  for (let i = 0; i < chunks; i++) {
    const r = await put(cookie, id, i, bytes.subarray(i * chunkSize, Math.min(bytes.length, (i + 1) * chunkSize)));
    assert.equal(r.status, 200, await r.clone().text());
  }
  const done = await mediaComplete.POST(req("POST", "/x", undefined, { cookie }), { params: { id } });
  assert.equal(done.status, 200, await done.clone().text());
  return { id, ...(await json(done)) } as { id: string; url: string; kind: string; size: number };
}

test("upload: a small image goes through init → chunk → complete and is served with caching headers", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const png = fakeFile(PNG_HEAD, 300);
  const up = await upload(admin, png, "photo.png");
  assert.equal(up.kind, "image");
  assert.equal(up.url, `/api/media/${up.id}.png`);

  const res = await serve(`${up.id}.png`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.match(res.headers.get("cache-control") ?? "", /immutable/);
  assert.equal(res.headers.get("accept-ranges"), "bytes");
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), png);

  const head = await serve(`${up.id}.png`, {}, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "300");
  assert.equal((await serve(`${up.id}.png`, { "if-none-match": `"${up.id}"` })).status, 304);
  assert.equal((await serve(`${up.id}.jpg`)).status, 200, "the extension is cosmetic, the stored type is used");
});

test("upload: a multi-chunk video is stored in pieces and served whole or by Range across chunk borders", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const size = MEDIA_CHUNK_BYTES * 2 + 1234;
  const mp4 = fakeFile(MP4_HEAD, size);
  const up = await upload(admin, mp4, "clip.mp4");
  assert.equal(up.kind, "video");
  assert.equal(up.size, size);

  const full = await serve(`${up.id}.mp4`);
  assert.equal(full.headers.get("content-type"), "video/mp4");
  const body = Buffer.from(await full.arrayBuffer());
  assert.equal(createHash("sha256").update(body).digest("hex"), createHash("sha256").update(mp4).digest("hex"));

  // a range that starts in chunk 0 and ends in chunk 1
  const from = MEDIA_CHUNK_BYTES - 5;
  const part = await serve(`${up.id}.mp4`, { range: `bytes=${from}-${from + 9}` });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), `bytes ${from}-${from + 9}/${size}`);
  assert.equal(part.headers.get("content-length"), "10");
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), mp4.subarray(from, from + 10));
  // open-ended and suffix ranges, as video players send them
  const tail = await serve(`${up.id}.mp4`, { range: `bytes=${size - 100}-` });
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), mp4.subarray(size - 100));
  const suffix = await serve(`${up.id}.mp4`, { range: "bytes=-50" });
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), mp4.subarray(size - 50));
  const bad = await serve(`${up.id}.mp4`, { range: `bytes=${size + 10}-` });
  assert.equal(bad.status, 416);
  assert.equal(bad.headers.get("content-range"), `bytes */${size}`);
});

test("upload: only admins; only real images/videos; sizes are checked; unfinished uploads are not served", async () => {
  assert.equal((await init(undefined, "a.png", 100)).status, 401);
  assert.equal((await init(await signIn("mgr", "mgr-pass-1"), "a.png", 100)).status, 403);
  const admin = await signIn("boss", "boss-pass-1");
  assert.equal((await init(admin, "a.png", 0)).status, 400);
  assert.equal((await init(admin, "a.png", 1.5)).status, 400);
  assert.equal((await init(admin, "", 10)).status, 400);
  assert.equal((await init(admin, "huge.mp4", 10 * 1024 * 1024 * 1024)).status, 413);

  // a "png" that is really a script / html is refused by its CONTENT and the file is dropped
  const html = Buffer.from("<html><script>alert(1)</script></html>".padEnd(64, " "));
  const start = await json(await init(admin, "evil.png", html.length));
  const refused = await put(admin, start.id, 0, html);
  assert.equal(refused.status, 415);
  assert.equal((await serve(`${start.id}.png`)).status, 404);
  assert.equal((await put(admin, start.id, 0, html)).status, 404, "the upload no longer exists");

  // an image over the image limit is refused as soon as the first chunk shows what it is
  const big = await json(await init(admin, "big.png", 11 * 1024 * 1024));
  assert.equal((await put(admin, big.id, 0, fakeFile(PNG_HEAD, MEDIA_CHUNK_BYTES))).status, 413);

  // chunk rules: wrong size, out of range, chunk before the first one, incomplete completion
  const size = MEDIA_CHUNK_BYTES + 500;
  const f = await json(await init(admin, "v.mp4", size));
  const data = fakeFile(MP4_HEAD, size);
  assert.equal((await put(admin, f.id, 0, data.subarray(0, 1000))).status, 400, "wrong chunk size");
  assert.equal((await put(admin, f.id, 2, data.subarray(0, 500))).status, 400, "no such chunk");
  assert.equal((await put(admin, f.id, 1, data.subarray(MEDIA_CHUNK_BYTES))).status, 409, "send chunk 0 first");
  assert.equal((await put(admin, f.id, 0, data.subarray(0, MEDIA_CHUNK_BYTES))).status, 200);
  const early = await mediaComplete.POST(req("POST", "/x", undefined, { cookie: admin }), { params: { id: f.id } });
  assert.equal(early.status, 409, "chunk 1 is missing");
  assert.equal((await serve(`${f.id}.mp4`)).status, 404, "not served until complete");
  assert.equal((await put(admin, f.id, 1, data.subarray(MEDIA_CHUNK_BYTES))).status, 200);
  assert.equal((await mediaComplete.POST(req("POST", "/x", undefined, { cookie: admin }), { params: { id: f.id } })).status, 200);
  assert.equal((await put(admin, f.id, 1, data.subarray(MEDIA_CHUNK_BYTES))).status, 404, "a finished file cannot be changed");

  assert.equal((await serve("not-a-file")).status, 404);
  assert.equal((await serve("00000000-0000-4000-8000-000000000000.png")).status, 404);
});

test("uploaded files work in content (slide clip) and the clean-up removes only what nothing uses", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const used = await upload(admin, fakeFile(MP4_HEAD, 5000), "bg.mp4");
  const unused = await upload(admin, fakeFile(PNG_HEAD, 400), "old.png");
  const fresh = await upload(admin, fakeFile(PNG_HEAD, 400), "new.png");
  const stuck = await json(await init(admin, "half.mp4", MEDIA_CHUNK_BYTES * 2));
  await put(admin, stuck.id, 0, fakeFile(MP4_HEAD, MEDIA_CHUNK_BYTES));

  const slide = await content.POST(req("POST", "/x", { title: "اسلاید", videoUrl: used.url, posterUrl: unused.url.replace(unused.id, fresh.id) }, { cookie: admin }), { params: { resource: "slides" } });
  assert.equal(slide.status, 201, await slide.clone().text());
  assert.equal((await json(slide)).item.videoUrl, used.url);

  // nothing is deleted while everything is recent (a form may be open) ...
  const pool = await db();
  const early = await json(await mediaPrune.POST(req("POST", "/x", undefined, { cookie: admin })));
  assert.equal(early.removed, 0);
  // ... then old unused files and old unfinished uploads go; used and recent ones stay
  await pool.query("UPDATE media_files SET created_at = now() - interval '2 days' WHERE id = ANY($1::uuid[])", [[used.id, unused.id, stuck.id]]);
  const pruned = await json(await mediaPrune.POST(req("POST", "/x", undefined, { cookie: admin })));
  assert.equal(pruned.removed, 2, JSON.stringify(pruned));
  assert.equal((await serve(`${used.id}.mp4`)).status, 200);
  assert.equal((await serve(`${unused.id}.png`)).status, 404);
  assert.equal((await serve(`${fresh.id}.png`)).status, 200, "referenced by the poster, and recent anyway");
  assert.equal((await pool.query("SELECT 1 FROM media_chunks WHERE file_id = $1", [stuck.id])).rowCount, 0, "chunks go with their file");
  assert.equal((await mediaPrune.POST(req("POST", "/x", undefined, { cookie: await signIn("mgr", "mgr-pass-1") }))).status, 403);
});

// ------------------------------------------------------------------------------------------ café menu

test("café menu: items and prices managed by the admin reach the page, in category order", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const add = (body: unknown) => content.POST(req("POST", "/x", body, { cookie: admin }), { params: { resource: "menu" } });
  const tea = (await json(await add({ category: "hot", name: "چای", price: "۵۰٬۰۰۰" }))).item;
  assert.equal(tea.price, 50000);
  const pizza = (await json(await add({ category: "food", name: "پیتزا", price: 300000, description: "مخصوص" }))).item;
  const coffee = (await json(await add({ category: "hot", name: "قهوه", price: 90000 }))).item;
  await add({ category: "cold", name: "موهیتو", price: 170000, isActive: false });

  assert.equal((await add({ category: "snack", name: "x", price: 1 })).status, 400);
  assert.equal((await add({ category: "hot", name: "x", price: -1 })).status, 400);
  assert.equal((await add({ category: "hot", name: "x" })).status, 400, "the price is required");
  assert.equal((await add({ category: "hot", name: "x", price: 1.5 })).status, 400);

  let menu = await getMenu();
  assert.deepEqual(menu.map((c) => c.id), ["hot", "food"], "cold has only a hidden item, so it is not shown");
  assert.deepEqual(menu[0].items.map((i) => [i.name, i.price]), [["چای", 50000], ["قهوه", 90000]]);
  assert.equal(menu[1].items[0].description, "مخصوص");

  // price change and reorder inside a category
  const patched = await contentItem.PATCH(req("PATCH", "/x", { price: 55000 }, { cookie: admin }), { params: { resource: "menu", id: tea.id } });
  assert.equal(patched.status, 200);
  const all = (await json(await content.GET(req("GET", "/x", undefined, { cookie: admin }), { params: { resource: "menu" } }))).items;
  const ids = all.map((i: any) => i.id);
  const moved = [coffee.id, ...ids.filter((id: string) => id !== coffee.id)];
  const ro = await reorder.PUT(req("PUT", "/x", { ids: moved }, { cookie: admin }), { params: { resource: "menu" } });
  assert.equal(ro.status, 200);
  menu = await getMenu();
  assert.deepEqual(menu[0].items.map((i) => [i.name, i.price]), [["قهوه", 90000], ["چای", 55000]]);

  // delete the pizza: the food category disappears
  assert.equal((await contentItem.DELETE(req("DELETE", "/x", undefined, { cookie: admin }), { params: { resource: "menu", id: pizza.id } })).status, 200);
  assert.deepEqual((await getMenu()).map((c) => c.id), ["hot"]);
  assert.equal((await content.POST(req("POST", "/x", { category: "hot", name: "x", price: 1 }, { cookie: await signIn("mgr", "mgr-pass-1") }), { params: { resource: "menu" } })).status, 403);
});
