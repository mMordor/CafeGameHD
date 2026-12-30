// PlayStation 5 reservations: the console is a third bookable category that reuses the same rules.
// Capacity and price come from lib/config.ts (owner-configurable placeholders), so these tests
// assert behavior relative to the configured values, not hard-coded numbers.
import test from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_SECRET = "p".repeat(40);
process.env.ADMIN_USERNAME = "boss";
process.env.ADMIN_PASSWORD = "boss-pass-1";
process.env.MANAGER_USERNAME = "mgr";
process.env.MANAGER_PASSWORD = "mgr-pass-1";
delete process.env.NODE_ENV;

const { initTestDb, cleanDb } = await import("./helpers");
await initTestDb();
const { installFakes, lastOtpCode } = await import("./helpers/fakes");
const fakes = installFakes();

const { TIERS, getTier, isTierId } = await import("../lib/config");
const { quote } = await import("../lib/pricing");
const { parseBooking } = await import("../lib/validate");
const { draftFromInput } = await import("../lib/domain/booking");
const { businessNow, isoAddDays } = await import("../lib/time");
const pub = await import("../app/api/reservations/route");
const verifyRoute = await import("../app/api/reservations/verify/route");
const login = await import("../app/api/admin/login/route");
const adm = await import("../app/api/admin/reservations/route");
const admId = await import("../app/api/admin/reservations/[id]/route");

const ps5 = getTier("ps5");
const today = businessNow().date;
const day = (n: number) => isoAddDays(today, n);
const now = { date: "2030-06-15", hour: 16, minute: 0 };

const req = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", origin: "http://localhost", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Response) => res.json() as Promise<any>;
async function signIn(user: string, pass: string) {
  const res = await login.POST(req("POST", "/api/admin/login", { username: user, password: pass }));
  assert.equal(res.status, 200);
  return (res.headers.get("set-cookie") as string).split(";")[0];
}
const book = (over: Record<string, unknown> = {}) =>
  pub.POST(req("POST", "/api/reservations", { tier: "ps5", seatCount: 1, date: day(2), startHour: 17, hours: 2, name: "علی رضایی", phone: "09121234567", note: "", ...over }));

test("ps5 is a console-type tier with a valid capacity, a price, specs and a complete theme", () => {
  assert.equal(isTierId("ps5"), true);
  assert.equal(ps5.kind, "console");
  assert.equal(ps5.unitFa, "کنسول");
  assert.ok(Number.isInteger(ps5.seats) && ps5.seats >= 1);
  assert.ok(Number.isInteger(ps5.pricePerSeatHour) && ps5.pricePerSeatHour > 0);
  assert.ok(ps5.specs.length >= 1);
  assert.match(ps5.specs.map((s) => s.value).join(" "), /PlayStation 5/);
  // every tier must define the same CSS variables, or the shared theme transition would leave stale colors
  const keys = Object.keys(TIERS[0].theme).sort();
  for (const t of TIERS) assert.deepEqual(Object.keys(t.theme).sort(), keys, t.id);
  for (const t of TIERS) {
    assert.ok(t.unitFa && t.unitPluralFa, t.id);
    assert.equal(t.kind, t.id === "ps5" ? "console" : "pc");
  }
});

test("existing PC tiers are unchanged by adding the console", () => {
  assert.equal(getTier("pc").pricePerSeatHour, 140000);
  assert.equal(getTier("pc").seats, 10);
  assert.equal(getTier("standard").pricePerSeatHour, 130000); // test fixtures
  assert.equal(getTier("pro").seats, 6);
});

test("pricing: price x consoles x hours, using the shared formula", () => {
  assert.equal(quote("ps5", 1, 1).total, ps5.pricePerSeatHour);
  assert.equal(quote("ps5", 1, 3).total, ps5.pricePerSeatHour * 3);
  assert.equal(quote("ps5", ps5.seats, 2).total, ps5.pricePerSeatHour * ps5.seats * 2);
});

test("validation: capacity comes from the ps5 tier, and messages say «کنسول»", () => {
  const ok = parseBooking({ tier: "ps5", seatCount: ps5.seats, date: "2030-06-16", startHour: 17, hours: 2, name: "علی رضایی", phone: "09121234567", note: "" }, { staff: false, now });
  assert.equal(ok.ok, true);
  const tooMany = parseBooking({ tier: "ps5", seatCount: ps5.seats + 1, date: "2030-06-16", startHour: 17, hours: 2, name: "علی رضایی", phone: "09121234567", note: "" }, { staff: false, now });
  assert.equal(tooMany.ok, false);
  if (!tooMany.ok) assert.match(tooMany.error, /کنسول/);
  const none = parseBooking({ tier: "ps5", seatCount: 0, date: "2030-06-16", startHour: 17, hours: 2, name: "علی رضایی", phone: "09121234567", note: "" }, { staff: false, now });
  assert.equal(none.ok, false);
  if (!none.ok) assert.match(none.error, /کنسول/);
  // PC tiers keep saying «سیستم»
  const pc = parseBooking({ tier: "standard", seatCount: 0, date: "2030-06-16", startHour: 18, hours: 1, name: "علی رضایی", phone: "09121234567", note: "" }, { staff: false, now });
  assert.equal(pc.ok, false);
  if (!pc.ok) assert.match(pc.error, /سیستم/);
});

test("store: console and PC capacity are independent; console slots fill up and release", async () => {
  await cleanDb();
  const { getStore } = await import("../lib/storage");
  const store = getStore();
  const mk = (tier: "standard" | "pro" | "ps5", seatCount: number, phone: string, over = {}) =>
    draftFromInput({ tier, seatCount, date: "2031-01-10", startHour: 18, hours: 2, name: "Test User", phone, note: "", ...over }, { source: "phone", status: "confirmed" });

  assert.ok((await store.create(mk("ps5", 1, "0911"))).ok);
  assert.ok((await store.create(mk("standard", 1, "0912"))).ok); // PC capacity, same time: independent

  // fill every console for the slot, then the next request is refused
  for (let n = 2; n <= ps5.seats; n++) assert.ok((await store.create(mk("ps5", 1, `09${n}0`))).ok);
  assert.equal((await store.create(mk("ps5", 1, "0999"))).ok, false);
  assert.equal((await store.listBlocking("2031-01-10", "ps5")).length, ps5.seats);
  assert.equal((await store.listBlocking("2031-01-10", "pro")).length, 0); // tiers stay separate

  // cancelling releases the console
  const first = (await store.listBlocking("2031-01-10", "ps5"))[0];
  assert.ok((await store.update(first.id, () => ({ patch: { status: "cancelled" } }))).ok);
  assert.ok((await store.create(mk("ps5", 1, "0777"))).ok);
});

test("API: online ps5 booking is pending until the SMS code is verified; per-hour occupancy", async () => {
  await cleanDb();
  const total = ps5.pricePerSeatHour * 1 * 2;
  const res = await book({ expectedTotal: total });
  assert.equal(res.status, 201);
  const body = await json(res);
  assert.equal(body.reservation.tier, "ps5");
  assert.equal(body.reservation.total, total);
  assert.equal(body.reservation.status, "pending");
  assert.match(body.reservation.serial, /^\d{4}$/);
  assert.ok(body.otp.expiresInSec > 0);

  const avail = await json(await pub.GET(req("GET", `/api/reservations?date=${day(2)}&tier=ps5`)));
  assert.equal(avail.capacity, ps5.seats);
  assert.equal(avail.occupancy.find((o: any) => o.hour === 17).occupied, 1);
  const pcAvail = await json(await pub.GET(req("GET", `/api/reservations?date=${day(2)}&tier=standard`)));
  assert.equal(pcAvail.capacity, 4);
  assert.ok(pcAvail.occupancy.every((o: any) => o.occupied === 0));

  const wrong = await book({ expectedTotal: 1 });
  assert.equal(wrong.status, 409);
  assert.equal((await json(wrong)).code, "PRICE_CHANGED");

  // the right code confirms it; the console stays held
  const ok = await verifyRoute.POST(req("POST", "/api/reservations/verify", { phone: "09121234567", serial: body.reservation.serial, code: lastOtpCode(fakes.sent) }));
  assert.equal(ok.status, 200);
  assert.equal((await json(ok)).reservation.status, "confirmed");
  const after = await json(await pub.GET(req("GET", `/api/reservations?date=${day(2)}&tier=ps5`)));
  assert.equal(after.occupancy.find((o: any) => o.hour === 17).occupied, 1);
});

test("API: a ps5 booking beyond the console count is rejected; unknown tiers are still refused", async () => {
  const over = await book({ seatCount: ps5.seats + 1, date: day(5), phone: "09125550003" });
  assert.equal(over.status, 400);
  assert.equal((await book({ tier: "xbox", date: day(5), phone: "09125550003" })).status, 400);
  assert.equal((await pub.GET(req("GET", `/api/reservations?date=${day(5)}&tier=xbox`))).status, 400);
});

test("admin: phone reservation for a console, tier filter, status flow and edit", async () => {
  await cleanDb();
  const cookie = await signIn("mgr", "mgr-pass-1");
  const h = { cookie };
  const created = await adm.POST(req("POST", "/api/admin/reservations", { tier: "ps5", seatCount: ps5.seats, date: day(4), startHour: 20, hours: 1, name: "مشتری تلفنی", phone: "", note: "" }, h));
  assert.equal(created.status, 201);
  const r = (await json(created)).reservation;
  assert.equal(r.source, "phone");
  assert.equal(r.tier, "ps5");
  assert.equal(r.total, ps5.pricePerSeatHour * ps5.seats);

  const clash = await adm.POST(req("POST", "/api/admin/reservations", { tier: "ps5", seatCount: ps5.seats, date: day(4), startHour: 20, hours: 1, name: "نفر دوم", phone: "" }, h));
  assert.equal(clash.status, 409);
  assert.match((await json(clash)).error, /ظرفیت/);

  const listed = await json(await adm.GET(req("GET", `/api/admin/reservations?date=${day(4)}&tier=ps5`, undefined, h)));
  assert.equal(listed.reservations.length, 1);
  assert.equal((await json(await adm.GET(req("GET", `/api/admin/reservations?date=${day(4)}&tier=pro`, undefined, h)))).reservations.length, 0);

  const patch = (body: unknown) => admId.PATCH(req("PATCH", `/api/admin/reservations/${r.id}`, body, h), { params: { id: r.id } });
  assert.equal((await patch({ status: "checked_in" })).status, 200);
  assert.equal((await patch({ status: "completed" })).status, 200);
  const edit = await patch({ tier: "ps5", seatCount: 1, date: day(4), startHour: 20, hours: 1, name: "x y", phone: "" });
  assert.equal(edit.status, 409); // completed bookings are not editable
});
