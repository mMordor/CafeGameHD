// End-to-end tests of the gamenet content API (real route handlers, real PostgreSQL via
// TEST_DATABASE_URL, same setup as tests/api.test.ts).
import test from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_SECRET = "z".repeat(40);
process.env.ADMIN_USERNAME = "boss";
process.env.ADMIN_PASSWORD = "boss-pass-1";
process.env.MANAGER_USERNAME = "mgr";
process.env.MANAGER_PASSWORD = "mgr-pass-1";
delete process.env.NODE_ENV;
delete process.env.TRUST_PROXY;

const { initTestDb, cleanContent } = await import("./helpers");
await initTestDb();

const login = await import("../app/api/admin/login/route");
const pub = await import("../app/api/gamenet/route");
const viewRoute = await import("../app/api/gamenet/videos/[id]/view/route");
const list = await import("../app/api/admin/gamenet/[resource]/route");
const item = await import("../app/api/admin/gamenet/[resource]/[id]/route");
const reorder = await import("../app/api/admin/gamenet/[resource]/reorder/route");
const { resetAll } = await import("../lib/rateLimit");

const req = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", origin: "http://localhost", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Response) => res.json() as Promise<any>;

async function signIn(user: string, pass: string): Promise<string> {
  const res = await login.POST(req("POST", "/api/admin/login", { username: user, password: pass }));
  assert.equal(res.status, 200);
  return (res.headers.get("set-cookie") as string).split(";")[0];
}

const create = (cookie: string, resource: string, body: unknown) =>
  list.POST(req("POST", `/api/admin/gamenet/${resource}`, body, { cookie }), { params: { resource } });
const all = (cookie: string, resource: string) =>
  list.GET(req("GET", `/api/admin/gamenet/${resource}`, undefined, { cookie }), { params: { resource } });
const patch = (cookie: string, resource: string, id: string, body: unknown) =>
  item.PATCH(req("PATCH", `/api/admin/gamenet/${resource}/${id}`, body, { cookie }), { params: { resource, id } });
const del = (cookie: string, resource: string, id: string) =>
  item.DELETE(req("DELETE", `/api/admin/gamenet/${resource}/${id}`, undefined, { cookie }), { params: { resource, id } });
const publicContent = async () => json(await pub.GET());

const slide = (over: Record<string, unknown> = {}) => ({
  badge: "تازه", title: "اسلاید ۱", description: "توضیح", buttonText: "رزرو", buttonLink: "/reserve", posterUrl: "/images/about/1big.jpg", ...over,
});

test.beforeEach(async () => {
  await cleanContent();
  resetAll();
});

test("access control: no session -> 401, manager -> 403, cross-site write -> 403", async () => {
  assert.equal((await list.GET(req("GET", "/api/admin/gamenet/slides"), { params: { resource: "slides" } })).status, 401);
  const mgr = await signIn("mgr", "mgr-pass-1");
  assert.equal((await all(mgr, "slides")).status, 403);
  assert.equal((await create(mgr, "slides", slide())).status, 403);
  const admin = await signIn("boss", "boss-pass-1");
  const evil = await list.POST(req("POST", "/api/admin/gamenet/slides", slide(), { cookie: admin, origin: "http://evil.example" }), { params: { resource: "slides" } });
  assert.equal(evil.status, 403);
  assert.equal((await all(admin, "nope")).status, 404);
  assert.equal((await all(admin, "slides; DROP TABLE reservations")).status, 404);
});

test("slides: create, list in order, patch, hide from the public page, delete", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const a = (await json(await create(admin, "slides", slide({ title: "اول" })))).item;
  const b = (await json(await create(admin, "slides", slide({ title: "دوم" })))).item;
  assert.ok(a.sortOrder < b.sortOrder, "new slides go to the end");

  const adminList = await json(await all(admin, "slides"));
  assert.deepEqual(adminList.items.map((s: any) => s.title), ["اول", "دوم"]);
  assert.equal(adminList.manualOrder, true);

  const pubBefore = await publicContent();
  assert.deepEqual(pubBefore.slides.map((s: any) => s.title), ["اول", "دوم"]);
  assert.equal("isActive" in pubBefore.slides[0], false, "internal fields are not public");
  assert.equal("createdAt" in pubBefore.slides[0], false);

  const hidden = await json(await patch(admin, "slides", a.id, { isActive: false }));
  assert.equal(hidden.item.isActive, false);
  assert.deepEqual((await publicContent()).slides.map((s: any) => s.title), ["دوم"]);
  assert.equal((await json(await all(admin, "slides"))).items.length, 2, "the admin still sees hidden items");

  const renamed = await json(await patch(admin, "slides", b.id, { title: "عنوان جدید" }));
  assert.equal(renamed.item.title, "عنوان جدید");
  assert.equal(renamed.item.posterUrl, "/images/about/1big.jpg", "untouched fields are kept");
  assert.ok(renamed.item.updatedAt);

  assert.equal((await patch(admin, "slides", b.id, { buttonText: "" })).status, 400, "button text without link");
  assert.equal((await patch(admin, "slides", b.id, {})).status, 400, "empty patch");
  assert.equal((await patch(admin, "slides", "00000000-0000-4000-8000-000000000000", { title: "x" })).status, 404);
  assert.equal((await patch(admin, "slides", "not-a-uuid", { title: "x" })).status, 404);

  assert.equal((await del(admin, "slides", a.id)).status, 200);
  assert.equal((await del(admin, "slides", a.id)).status, 404);
  assert.equal((await json(await all(admin, "slides"))).items.length, 1);
});

test("validation errors name the field and nothing is saved", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const res = await create(admin, "slides", slide({ posterUrl: "javascript:alert(1)" }));
  assert.equal(res.status, 400);
  const body = await json(res);
  assert.equal(body.code, "VALIDATION");
  assert.equal(body.field, "posterUrl");
  assert.equal((await json(await all(admin, "slides"))).items.length, 0);
  const notJson = await list.POST(req("POST", "/api/admin/gamenet/slides", undefined, { cookie: admin, "content-type": "text/plain" }), { params: { resource: "slides" } });
  assert.equal(notJson.status, 415);
});

test("reorder: new order is stored and shown publicly; a stale list is rejected", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const ids: string[] = [];
  for (const t of ["الف", "ب", "ج"]) ids.push((await json(await create(admin, "games", { title: t, category: "x", description: "d", imageUrl: "/images/about/1big.jpg" }))).item.id);

  const put = (resource: string, body: unknown) =>
    reorder.PUT(req("PUT", `/api/admin/gamenet/${resource}/reorder`, body, { cookie: admin }), { params: { resource } });

  const ok = await put("games", { ids: [ids[2], ids[0], ids[1]] });
  assert.equal(ok.status, 200);
  assert.deepEqual((await publicContent()).games.map((g: any) => g.title), ["ج", "الف", "ب"]);

  assert.equal((await put("games", { ids: [ids[0], ids[1]] })).status, 409, "missing an item");
  assert.equal((await put("games", { ids: [ids[0], ids[0], ids[1]] })).status, 400, "duplicate id");
  assert.equal((await put("games", { ids: ["x"] })).status, 400);
  assert.equal((await put("games", { ids: [ids[2], ids[0], ids[1], "00000000-0000-4000-8000-000000000000"] })).status, 409, "unknown item");
  assert.equal((await put("news", { ids: [] })).status, 400, "news has no manual order");
  assert.deepEqual((await publicContent()).games.map((g: any) => g.title), ["ج", "الف", "ب"], "failed attempts changed nothing");
});

test("news: newest first, hidden items not public, color token validated", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const mk = (title: string, publishedAt: string, extra: Record<string, unknown> = {}) =>
    create(admin, "news", { category: "خبر", title, summary: "خلاصه", publishedAt, ...extra });
  await mk("قدیمی", "2031-01-01T00:00:00Z");
  await mk("جدید", "2031-03-01T00:00:00Z", { color: "amber" });
  const hidden = (await json(await mk("پنهان", "2031-04-01T00:00:00Z", { isActive: false }))).item;
  assert.equal(hidden.isActive, false);
  assert.deepEqual((await publicContent()).news.map((n: any) => n.title), ["جدید", "قدیمی"]);
  assert.equal((await publicContent()).news[0].color, "amber");
  assert.equal((await mk("بد", "2031-01-01T00:00:00Z", { color: "bg-red-500" })).status, 400);
});

test("events: finished ones are hidden publicly, sorted by start, numbers come back as numbers", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const mk = (title: string, startAt: string, extra: Record<string, unknown> = {}) =>
    create(admin, "events", { gameName: "Valorant", title, description: "توضیح", startAt, ...extra });
  const late = (await json(await mk("دیرتر", "2031-06-02T10:00:00Z", { prizePool: "۳۵,۰۰۰,۰۰۰", capacityTotal: 16, capacityFilled: 2 }))).item;
  await mk("زودتر", "2031-06-01T10:00:00Z");
  const done = (await json(await mk("تمام‌شده", "2031-05-01T10:00:00Z", { status: "finished" }))).item;

  assert.equal(late.prizePool, 35000000);
  assert.equal(typeof late.prizePool, "number");
  assert.equal(late.capacityTotal, 16);
  const pubEvents = (await publicContent()).events;
  assert.deepEqual(pubEvents.map((e: any) => e.title), ["زودتر", "دیرتر"]);
  assert.equal(pubEvents[0].prizePool, null);
  assert.equal(pubEvents[0].registration, "site");
  assert.equal(pubEvents[0].canRegister, true);
  assert.equal((await json(await all(admin, "events"))).items.length, 3);

  // capacity rules, on create and on update (merged with the stored record)
  assert.equal((await mk("بد", "2031-06-03T10:00:00Z", { capacityTotal: 4, capacityFilled: 5 })).status, 400);
  assert.equal((await patch(admin, "events", late.id, { capacityFilled: 17 })).status, 400);
  assert.equal((await patch(admin, "events", late.id, { capacityTotal: 1 })).status, 400);
  assert.equal((await patch(admin, "events", late.id, { capacityFilled: 16 })).status, 200);
  assert.equal((await patch(admin, "events", done.id, { status: "open" })).status, 200);
  assert.equal((await publicContent()).events.length, 3, "re-opened event shows again");
});

test("videos: embed address is computed server-side; view counter; client cannot set provider/views", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const created = await json(await create(admin, "videos", {
    title: "فینال", category: "cafe", sourceUrl: "https://www.aparat.com/v/rqi5u7c", duration: "02:45",
    provider: "file", embedUrl: "https://evil.example/x", views: 999,
  }));
  const v = created.item;
  assert.equal(v.provider, "aparat");
  assert.equal(v.embedUrl, "https://www.aparat.com/video/video/embed/videohash/rqi5u7c/vt/frame");
  assert.equal(v.views, 0);
  assert.equal(v.category, "cafe");

  assert.equal((await create(admin, "videos", { title: "x", sourceUrl: "https://evil.example/watch?v=1" })).status, 400);

  const yt = await json(await patch(admin, "videos", v.id, { sourceUrl: "https://youtu.be/dQw4w9WgXcQ", views: 5 }));
  assert.equal(yt.item.provider, "youtube");
  assert.equal(yt.item.embedUrl, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(yt.item.views, 0, "views cannot be edited by the client");

  const view = (id: string, headers: Record<string, string> = {}) =>
    viewRoute.POST(req("POST", `/api/gamenet/videos/${id}/view`, undefined, headers), { params: { id } });
  assert.deepEqual(await json(await view(v.id)), { counted: true, views: 1 });
  assert.deepEqual(await json(await view(v.id)), { counted: true, views: 2 });
  assert.equal((await view("00000000-0000-4000-8000-000000000000")).status, 404);
  assert.equal((await view("nope")).status, 404);
  assert.equal((await view(v.id, { origin: "http://evil.example" })).status, 403);
  const pubVideo = (await publicContent()).videos[0];
  assert.equal(pubVideo.views, 2);
  assert.equal(pubVideo.provider, "youtube");
  assert.equal("sourceUrl" in pubVideo, false);

  await patch(admin, "videos", v.id, { isActive: false });
  assert.equal((await view(v.id)).status, 404, "hidden videos are not counted");
});

test("public endpoint: everything in one payload, cacheable for a short time, empty database is fine", async () => {
  const res = await pub.GET();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control") ?? "", /s-maxage=30/);
  assert.deepEqual(await json(res), { slides: [], news: [], games: [], events: [], videos: [] });
});
