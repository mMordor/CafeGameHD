// End-to-end tests of the real route handlers (called directly with Request objects).
// The SMS client is a fake installed on the global singleton; data lives in PostgreSQL
// (TEST_DATABASE_URL, loaded by tests/helpers.ts).
//
// Online flow under test (no payment):  POST /api/reservations  → "pending" + SMS code
//                                       POST /api/reservations/verify → "confirmed" (or "expired")
import test from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_SECRET = "z".repeat(40);
process.env.ADMIN_USERNAME = "boss";
process.env.ADMIN_PASSWORD = "boss-pass-1";
process.env.MANAGER_USERNAME = "mgr";
process.env.MANAGER_PASSWORD = "mgr-pass-1";
// manager + admin both receive the reservation SMS
process.env.MANAGEMENT_NOTIFY_PHONE = "09120000111,09120000222";
delete process.env.NODE_ENV;
delete process.env.TRUST_PROXY;

const { initTestDb, cleanDb } = await import("./helpers");
await initTestDb();

const { installFakes, lastOtpCode } = await import("./helpers/fakes");
const fakes = installFakes();

const pub = await import("../app/api/reservations/route");
const verifyRoute = await import("../app/api/reservations/verify/route");
const resendRoute = await import("../app/api/reservations/resend/route");
const login = await import("../app/api/admin/login/route");
const logout = await import("../app/api/admin/logout/route");
const adm = await import("../app/api/admin/reservations/route");
const admId = await import("../app/api/admin/reservations/[id]/route");
const { businessNow, isoAddDays } = await import("../lib/time");
const { resetAll } = await import("../lib/rateLimit");
const { toPersianDigits } = await import("../lib/format");

const today = businessNow().date;
const day = (n: number) => isoAddDays(today, n);
const g = globalThis as unknown as { __gzStore?: unknown; __gzPool?: unknown };

const req = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", origin: "http://localhost", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Response) => res.json() as Promise<any>;

const PHONE = "09121234567";
const booking = (over: Record<string, unknown> = {}) => ({
  tier: "standard", seatCount: 2, date: day(3), startHour: 18, hours: 3,
  name: "علی رضایی", phone: PHONE, note: "", expectedTotal: 780000, ...over,
});

const create = (over: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  pub.POST(req("POST", "/api/reservations", booking(over), headers));
const verify = (phone: string, serial: string, code: string) =>
  verifyRoute.POST(req("POST", "/api/reservations/verify", { phone, serial, code }));
const resend = (phone: string, serial: string) =>
  resendRoute.POST(req("POST", "/api/reservations/resend", { phone, serial }));

// Creates a pending reservation and returns its serial; the SMS code is read from the fake outbox.
async function reserve(over: Record<string, unknown> = {}) {
  const res = await create(over);
  assert.equal(res.status, 201, await res.clone().text());
  const body = await json(res);
  return { body, serial: body.reservation.serial as string, phone: (over.phone as string) ?? PHONE, code: lastOtpCode(fakes.sent) };
}

const occupiedAt = async (date: string, tier: string, hour: number) => {
  const avail = await json(await pub.GET(req("GET", `/api/reservations?date=${date}&tier=${tier}`)));
  return avail.occupancy.find((o: any) => o.hour === hour).occupied as number;
};

test("public availability: validates input and exposes capacity + hourly occupancy only", async () => {
  await cleanDb();
  assert.equal((await pub.GET(req("GET", "/api/reservations?date=nope&tier=standard"))).status, 400);
  assert.equal((await pub.GET(req("GET", `/api/reservations?date=${day(3)}&tier=vip`))).status, 400);
  const ok = await pub.GET(req("GET", `/api/reservations?date=${day(3)}&tier=standard`));
  assert.equal(ok.status, 200);
  const body = await json(ok);
  assert.equal(body.capacity, 4);
  assert.ok(Array.isArray(body.occupancy));
  assert.ok(!("booked" in body));
});

test("creating a reservation: pending, capacity held, SMS code sent, nothing about payment", async () => {
  await cleanDb();
  const before = fakes.sent.length;
  const res = await create();
  assert.equal(res.status, 201);
  const body = await json(res);
  assert.match(body.reservation.serial, /^\d{4}$/);
  assert.equal(body.reservation.status, "pending");
  assert.equal(body.reservation.total, 780000); // 130,000 x 2 x 3
  assert.equal(body.reservation.seatCount, 2);
  assert.ok(body.reservation.verifyBy, "pending reservations carry a verification deadline");
  assert.ok(body.otp.expiresInSec > 0);
  assert.ok(!("paymentUrl" in body));
  assert.ok(!("id" in body.reservation) && !("name" in body.reservation) && !("phone" in body.reservation));

  // exactly one SMS: the code, sent to the customer's number
  const sms = fakes.sent.slice(before);
  assert.equal(sms.length, 1);
  assert.equal(sms[0].to, PHONE);
  assert.match(sms[0].text, /\b\d{6}\b/);

  // pending holds capacity: the availability endpoint shows it occupied
  assert.equal(await occupiedAt(day(3), "standard", 18), 2);
  assert.equal(await occupiedAt(day(3), "standard", 20), 2);
  assert.equal(await occupiedAt(day(3), "standard", 21), 0); // outside 18-21
});

test("the right code confirms the reservation and texts management (manager + admin)", async () => {
  await cleanDb();
  const { serial, phone, code } = await reserve();
  const before = fakes.sent.length;

  const ok = await verify(phone, serial, code);
  assert.equal(ok.status, 200, await ok.clone().text());
  const body = await json(ok);
  assert.equal(body.reservation.serial, serial);
  assert.equal(body.reservation.status, "confirmed");

  // both management numbers got the reservation details with the booking code
  const mgmt = fakes.sent.slice(before);
  assert.deepEqual(mgmt.map((s) => s.to).sort(), ["09120000111", "09120000222"]);
  for (const s of mgmt) {
    assert.ok(s.text.includes(toPersianDigits(serial)));
    assert.ok(s.text.includes(PHONE));
    assert.ok(s.text.includes("علی رضایی"));
  }

  // the dashboard sees a confirmed online reservation; the capacity stays held
  const cookie = await signIn("boss", "boss-pass-1");
  const all = await json(await adm.GET(req("GET", `/api/admin/reservations?date=${day(3)}`, undefined, { cookie })));
  assert.equal(all.reservations.length, 1);
  assert.equal(all.reservations[0].status, "confirmed");
  assert.equal(all.reservations[0].source, "online");
  assert.equal(await occupiedAt(day(3), "standard", 18), 2);

  // verifying again is refused (the code was consumed and the booking is already confirmed)
  const again = await verify(phone, serial, code);
  assert.equal(again.status, 409);
  assert.equal((await json(again)).code, "ALREADY_CONFIRMED");
});

test("management SMS delivery is best-effort: a provider failure never undoes a verified booking", async () => {
  await cleanDb();
  const { serial, phone, code } = await reserve();
  fakes.failSms(true); // management delivery is best-effort: a provider failure must not undo the booking
  const ok = await verify(phone, serial, code);
  fakes.failSms(false);
  assert.equal(ok.status, 200);
  assert.equal((await json(ok)).reservation.status, "confirmed");
});

test("provider-generated OTP (Melipayamak OTP service): its code is what the customer must enter", async () => {
  await cleanDb();
  fakes.useProviderOtp("48213"); // 5 digits: the code length is decided by the provider
  try {
    const { serial, phone } = await reserve({ phone: "09125551234" });
    assert.equal(lastOtpCode(fakes.sent), "48213");
    // an app-generated look-alike is not accepted; the provider's code is
    assert.equal((await verify(phone, serial, "123456")).status, 400);
    const ok = await verify(phone, serial, "48213");
    assert.equal(ok.status, 200, await ok.clone().text());
    assert.equal((await json(ok)).reservation.status, "confirmed");

    // provider failure → the pending reservation is released
    fakes.failSms(true);
    const res = await create({ date: day(5), phone: "09125551235" });
    fakes.failSms(false);
    assert.equal(res.status, 503);
    assert.equal(await occupiedAt(day(5), "standard", 18), 0);
  } finally {
    fakes.useProviderOtp(null);
  }
});

test("five wrong codes expire the reservation and release its capacity", async () => {
  await cleanDb();
  const { serial, phone, code } = await reserve();
  for (let i = 0; i < 4; i++) {
    const r = await verify(phone, serial, "000000");
    assert.equal(r.status, 400);
    assert.equal((await json(r)).code, "OTP_INVALID");
  }
  const last = await verify(phone, serial, "000000");
  assert.equal(last.status, 410);
  assert.equal((await json(last)).code, "OTP_EXHAUSTED");

  // the reservation is expired: capacity is free again and even the right code is dead
  assert.equal(await occupiedAt(day(3), "standard", 18), 0);
  const dead = await verify(phone, serial, code);
  assert.equal(dead.status, 410);
  assert.equal((await json(dead)).code, "RESERVATION_EXPIRED");
  const pool = await (await import("./helpers")).db();
  assert.equal((await pool.query(`SELECT status FROM reservations`)).rows[0].status, "expired");
  assert.ok(!fakes.sent.some((s) => s.to === "09120000111" && s.text.includes(toPersianDigits(serial))), "management is not told about unverified bookings");
});

test("no verification before the deadline → the reservation expires and frees the capacity", async () => {
  await cleanDb();
  const pool = await (await import("./helpers")).db();
  const { serial, phone, code } = await reserve();
  await pool.query(`UPDATE reservations SET payment_expires_at = now() - interval '1 minute'`);

  const late = await verify(phone, serial, code);
  assert.equal(late.status, 410);
  assert.equal((await json(late)).code, "RESERVATION_EXPIRED");
  assert.equal((await pool.query(`SELECT status FROM reservations`)).rows[0].status, "expired");
  assert.equal(await occupiedAt(day(3), "standard", 18), 0);
});

test("verify refuses a wrong serial or a different phone, and rejects malformed input", async () => {
  await cleanDb();
  const { serial, phone, code } = await reserve();
  const otherSerial = serial === "0001" ? "0002" : "0001";
  assert.equal((await verify(phone, otherSerial, code)).status, 410);
  assert.equal((await verify("09129998888", serial, code)).status, 410);
  assert.equal((await verify("123", serial, code)).status, 400);
  assert.equal((await verify(phone, "12", code)).status, 400);
  assert.equal((await verify(phone, serial, "12")).status, 400);
  // still pending and confirmable with the right data
  assert.equal((await verify(phone, serial, code)).status, 200);
});

test("resend: a new code replaces the old one; sends are rate limited per phone", async () => {
  await cleanDb();
  const { serial, phone, code: first } = await reserve();
  const r = await resend(phone, serial);
  assert.equal(r.status, 200);
  const second = lastOtpCode(fakes.sent);
  if (second !== first) {
    const old = await verify(phone, serial, first); // the old code no longer matches
    assert.equal(old.status, 400);
  }
  assert.equal((await verify(phone, serial, second)).status, 200);

  // 5 SMS per phone per 10 minutes (the create above counted as the first)
  await cleanDb();
  const b = await reserve({ date: day(4) });
  for (let i = 0; i < 4; i++) assert.equal((await resend(b.phone, b.serial)).status, 200);
  const sixth = await resend(b.phone, b.serial);
  assert.equal(sixth.status, 429);
  assert.equal((await json(sixth)).code, "RATE_LIMITED");

  // unknown reservation / malformed input
  resetAll();
  assert.equal((await resend(b.phone, "9999")).status, 410);
  assert.equal((await resend("abc", b.serial)).status, 400);
});

test("submitting the same pending booking again returns the same reservation with a fresh code (no second row)", async () => {
  await cleanDb();
  const first = await json(await create());
  const again = await create();
  assert.equal(again.status, 200); // duplicate → same reservation
  const second = await json(again);
  assert.equal(second.reservation.serial, first.reservation.serial);
  const cookie = await signIn("boss", "boss-pass-1");
  const all = await json(await adm.GET(req("GET", `/api/admin/reservations?date=${day(3)}`, undefined, { cookie })));
  assert.equal(all.reservations.length, 1);
  assert.equal((await verify(PHONE, second.reservation.serial, lastOtpCode(fakes.sent))).status, 200);

  // once confirmed, the identical booking is a plain duplicate
  const dup = await create();
  assert.equal(dup.status, 409);
  assert.equal((await json(dup)).code, "DUPLICATE");
});

test("if the SMS cannot be sent, no reservation is left holding capacity", async () => {
  await cleanDb();
  fakes.failSms(true);
  const res = await create();
  fakes.failSms(false);
  assert.equal(res.status, 503);
  assert.equal((await json(res)).code, "SMS_UNAVAILABLE");
  assert.equal(await occupiedAt(day(3), "standard", 18), 0);
  // the customer can simply try again
  assert.equal((await create()).status, 201);
});

test("phone numbers are stored in one canonical shape so the code can be matched", async () => {
  await cleanDb();
  const res = await create({ phone: "+98 912 123 4567" });
  assert.equal(res.status, 201);
  const sms = fakes.sent[fakes.sent.length - 1];
  assert.equal(sms.to, PHONE);
  const { serial } = (await json(res)).reservation;
  assert.equal((await verify("۰۹۱۲۱۲۳۴۵۶۷", serial, lastOtpCode(fakes.sent))).status, 200);
});

test("capacity conflicts and stale totals are rejected", async () => {
  await cleanDb();
  assert.equal((await create({ seatCount: 2, hours: 1, startHour: 19, expectedTotal: 260000 })).status, 201);
  const full = await create({ seatCount: 3, hours: 1, startHour: 19, expectedTotal: 390000, phone: "09125550001" });
  assert.equal(full.status, 409);
  assert.equal((await json(full)).code, "SEAT_TAKEN");

  const price = await create({ seatCount: 4, date: day(4), hours: 1, expectedTotal: 1 });
  assert.equal(price.status, 409);
  const priceBody = await json(price);
  assert.equal(priceBody.code, "PRICE_CHANGED");
  assert.equal(priceBody.total, 520000); // 130,000 x 4 x 1
});

test("invalid bookings are rejected with 400", async () => {
  await cleanDb();
  const bad = async (over: Record<string, unknown>) =>
    (await create({ date: day(6), expectedTotal: undefined, ...over })).status;
  assert.equal(await bad({ seatCount: 5 }), 400); // standard has 4
  assert.equal(await bad({ seatCount: 0 }), 400);
  assert.equal(await bad({ seatCount: 1.5 }), 400);
  assert.equal(await bad({ seatCount: undefined }), 400);
  assert.equal(await bad({ hours: 0 }), 400);
  assert.equal(await bad({ hours: 99 }), 400);
  assert.equal(await bad({ date: day(-1) }), 400);
  assert.equal(await bad({ date: day(60) }), 400);
  assert.equal(await bad({ phone: "abc" }), 400);
  assert.equal(await bad({ phone: "02112345678" }), 400); // a landline cannot receive the SMS code
  assert.equal(await bad({ name: "x" }), 400);
  assert.equal(await bad({ tier: "pro", seatCount: 7 }), 400);
});

test("bots and malformed requests: honeypot, wrong content type, cross-site origin, bad JSON", async () => {
  assert.equal((await create({ date: day(7), website: "http://spam" })).status, 400);
  const form = new Request("http://localhost/api/reservations", { method: "POST", headers: { "content-type": "text/plain", origin: "http://localhost" }, body: "x" });
  assert.equal((await pub.POST(form)).status, 415);
  const evil = new Request("http://localhost/api/reservations", { method: "POST", headers: { "content-type": "application/json", origin: "http://evil.example" }, body: "{}" });
  assert.equal((await pub.POST(evil)).status, 403);
  const broken = new Request("http://localhost/api/reservations", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: "{oops" });
  assert.equal((await pub.POST(broken)).status, 400);
  const evilVerify = new Request("http://localhost/api/reservations/verify", { method: "POST", headers: { "content-type": "application/json", origin: "http://evil.example" }, body: "{}" });
  assert.equal((await verifyRoute.POST(evilVerify)).status, 403);
});

test("idempotency key: a retried submission returns the same reservation and creates only one (one SMS)", async () => {
  await cleanDb();
  const before = fakes.sent.length;
  const body = booking({ seatCount: 4, date: day(8), hours: 1, expectedTotal: 520000 });
  const headers = { "idempotency-key": "retry-key-12345" };
  const [a, b] = await Promise.all([pub.POST(req("POST", "/api/reservations", body, headers)), pub.POST(req("POST", "/api/reservations", body, headers))]);
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal((await json(a)).reservation.serial, (await json(b)).reservation.serial);
  assert.equal(fakes.sent.length - before, 1);
  const cookieMgr = await signIn("mgr", "mgr-pass-1");
  const all = await json(await adm.GET(req("GET", `/api/admin/reservations?date=${day(8)}`, undefined, { cookie: cookieMgr })));
  assert.equal(all.reservations.length, 1);
});

test("per-phone cap: a 4th active online booking from one phone is refused", async () => {
  await cleanDb();
  const mk = (n: number) => booking({ seatCount: 1, date: day(9 + n), hours: 1, startHour: 12, phone: "09126660000", expectedTotal: 130000 });
  for (let i = 0; i < 3; i++) assert.equal((await pub.POST(req("POST", "/api/reservations", mk(i)))).status, 201);
  const fourth = await pub.POST(req("POST", "/api/reservations", mk(3)));
  assert.equal(fourth.status, 429);
  assert.equal((await json(fourth)).code, "PHONE_LIMIT");
});

async function signIn(user: string, pass: string) {
  const res = await login.POST(req("POST", "/api/admin/login", { username: user, password: pass }));
  assert.equal(res.status, 200, await res.clone().text());
  return (res.headers.get("set-cookie") as string).split(";")[0];
}

test("admin API: every endpoint requires a session; role limits are enforced", async () => {
  const noAuth = [
    await adm.GET(req("GET", "/api/admin/reservations")),
    await adm.POST(req("POST", "/api/admin/reservations", booking())),
    await admId.PATCH(req("PATCH", "/api/admin/reservations/x", { status: "cancelled" }), { params: { id: "x" } }),
    await admId.DELETE(req("DELETE", "/api/admin/reservations/x"), { params: { id: "x" } }),
  ];
  for (const r of noAuth) assert.equal(r.status, 401);
  assert.equal((await adm.GET(req("GET", "/api/admin/reservations", undefined, { cookie: "gz_session=forged.value" }))).status, 401);
  assert.equal((await login.POST(req("POST", "/api/admin/login", { username: "boss", password: "wrong" }))).status, 401);

  const mgr = await signIn("mgr", "mgr-pass-1");
  const full = await json(await adm.GET(req("GET", `/api/admin/reservations?date=${day(3)}`, undefined, { cookie: mgr })));
  assert.equal(full.role, "manager");
  const id = full.reservations[0]?.id ?? "x";
  assert.equal((await admId.DELETE(req("DELETE", `/api/admin/reservations/${id}`, undefined, { cookie: mgr }), { params: { id } })).status, 403);
  assert.equal((await adm.POST(req("POST", "/api/admin/reservations", booking({ date: day(20) }), { cookie: mgr, origin: "http://evil.example" }))).status, 403);
});

test("staff can book phone reservations directly (no SMS verification), status rules, edit rules, admin delete", async () => {
  await cleanDb();
  const admin = await signIn("boss", "boss-pass-1");
  const h = { cookie: admin };

  const created = await adm.POST(req("POST", "/api/admin/reservations", { tier: "pro", seatCount: 3, date: day(13), startHour: 20, hours: 2, name: "مشتری تلفنی", phone: "", note: "سه سیستم کنار هم" }, h));
  assert.equal(created.status, 201);
  const r = (await json(created)).reservation;
  assert.equal(r.source, "phone");
  assert.equal(r.status, "confirmed");
  assert.equal(r.paymentExpiresAt, null);
  assert.equal(r.createdBy, "boss");
  assert.equal(r.total, 140000 * 3 * 2);
  assert.match(r.serial, /^\d{4}$/);

  const clash = await adm.POST(req("POST", "/api/admin/reservations", { tier: "pro", seatCount: 4, date: day(13), startHour: 21, hours: 1, name: "نفر دوم", phone: "" }, h));
  assert.equal(clash.status, 409);

  const patch = (id: string, body: unknown) => admId.PATCH(req("PATCH", `/api/admin/reservations/${id}`, body, h), { params: { id } });
  assert.equal((await patch(r.id, { status: "completed" })).status, 409); // must check in first
  assert.equal((await patch(r.id, { status: "nonsense" })).status, 400);
  assert.equal((await patch(r.id, { status: "checked_in" })).status, 200);
  assert.equal((await patch(r.id, { status: "checked_in" })).status, 200); // repeat = harmless no-op
  assert.equal((await patch(r.id, { status: "no_show" })).status, 409);
  assert.equal((await patch(r.id, { status: "confirmed", tier: "pro" })).status, 400); // not both at once

  // edit: fewer systems, price recalculated from the stored unit price
  const edit = await patch(r.id, { tier: "pro", seatCount: 2, date: day(13), startHour: 20, hours: 1, name: "مشتری تلفنی", phone: "", note: "" });
  assert.equal(edit.status, 200);
  assert.equal((await json(edit)).reservation.total, 140000 * 2 * 1);

  // cancel → capacity is free again for online customers
  assert.equal((await patch(r.id, { status: "cancelled" })).status, 200);
  const online = await create({ tier: "pro", seatCount: 6, date: day(13), startHour: 20, hours: 1, expectedTotal: 840000, phone: "09127770000" });
  assert.equal(online.status, 201);

  // a cancelled booking cannot be edited, and reinstating it now conflicts
  assert.equal((await patch(r.id, { tier: "pro", seatCount: 1, date: day(13), startHour: 20, hours: 1, name: "x y", phone: "" })).status, 409);
  assert.equal((await patch(r.id, { status: "confirmed" })).status, 409);

  // only an admin may permanently delete
  assert.equal((await admId.DELETE(req("DELETE", `/api/admin/reservations/${r.id}`, undefined, h), { params: { id: r.id } })).status, 200);
  assert.equal((await admId.DELETE(req("DELETE", `/api/admin/reservations/${r.id}`, undefined, h), { params: { id: r.id } })).status, 404);
});

test("session cookie: logout clears it; a password change invalidates existing sessions", async () => {
  const cookie = await signIn("boss", "boss-pass-1");
  assert.equal((await adm.GET(req("GET", "/api/admin/reservations", undefined, { cookie }))).status, 200);
  const out = await logout.POST(req("POST", "/api/admin/logout"));
  assert.match(out.headers.get("set-cookie") as string, /Max-Age=0/);
  process.env.ADMIN_PASSWORD = "boss-pass-2";
  assert.equal((await adm.GET(req("GET", "/api/admin/reservations", undefined, { cookie }))).status, 401);
  process.env.ADMIN_PASSWORD = "boss-pass-1";
});

test("login brute-force protection locks a username after repeated failures", async () => {
  resetAll();
  let last = 0;
  for (let i = 0; i < 9; i++) {
    const r = await login.POST(req("POST", "/api/admin/login", { username: "victim", password: `guess${i}` }, { "x-forwarded-for": `1.1.1.${i}` }));
    last = r.status;
  }
  assert.equal(last, 429);
  assert.equal((await login.POST(req("POST", "/api/admin/login", { username: "mgr", password: "mgr-pass-1" }))).status, 200);
});

test("a missing DATABASE_URL is reported as 503, not a crash", async () => {
  await cleanDb();
  const saved = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  g.__gzStore = undefined;
  g.__gzPool = undefined;
  const res = await pub.GET(req("GET", `/api/reservations?date=${day(3)}&tier=standard`));
  assert.equal(res.status, 503);
  assert.equal((await json(res)).code, "STORAGE_UNAVAILABLE");
  process.env.DATABASE_URL = saved;
  g.__gzStore = undefined;
  g.__gzPool = undefined;
});
