// End-to-end tests of daypass (real route handlers, real PostgreSQL via TEST_DATABASE_URL, fake SMS, fake gateway).
import test from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_SECRET = "z".repeat(40);
process.env.ADMIN_USERNAME = "boss";
process.env.ADMIN_PASSWORD = "boss-pass-1";
process.env.MANAGER_USERNAME = "mgr";
process.env.MANAGER_PASSWORD = "mgr-pass-1";
process.env.MANAGEMENT_NOTIFY_PHONE = "09120000111";
process.env.PAYMENT_PROVIDER = "fake";
delete process.env.NODE_ENV;
delete process.env.TRUST_PROXY;
delete process.env.SITE_URL;

const { initTestDb, db } = await import("./helpers");
await initTestDb();
const { installFakes, lastOtpCode } = await import("./helpers/fakes");
const fakes = installFakes();

const login = await import("../app/api/admin/login/route");
const pkgList = await import("../app/api/admin/daypass-packages/route");
const pkgItem = await import("../app/api/admin/daypass-packages/[id]/route");
const dpRoute = await import("../app/api/daypass/route");
const verifyRoute = await import("../app/api/reservations/verify/route");
const publicReservations = await import("../app/api/reservations/route");
const payStart = await import("../app/api/payments/start/route");
const callback = await import("../app/api/payments/callback/route");
const adminRes = await import("../app/api/admin/reservations/route");
const adminResItem = await import("../app/api/admin/reservations/[id]/route");
const adminPay = await import("../app/api/admin/reservations/[id]/payment/route");
const { SITE } = await import("../lib/config");
const { getStore, getPaymentStore } = await import("../lib/storage");
const { businessNow, isoAddDays } = await import("../lib/time");
const { resetAll } = await import("../lib/rateLimit");

const A = SITE.openHour + 2;
const B = A + 5;
const day = (n: number) => isoAddDays(businessNow().date, n);
const P1 = "09121111111", P2 = "09122222222", P3 = "09123333333", P4 = "09124444444";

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
  const pool = await db();
  await pool.query("TRUNCATE payments, reservations, daypass_packages, otp_verifications");
  resetAll();
  fakes.sent.length = 0;
  fakes.failSms(false);
  process.env.PAYMENT_PROVIDER = "fake";
});

// ------------------------------------------------------------------------------------------------ helpers
async function mkPackage(admin: string, over: Record<string, unknown> = {}) {
  const r = await pkgList.POST(req("POST", "/x", { name: "پکیج daypass", startHour: A, endHour: B, price: 550000, tierIds: ["pc", "ps5"], ...over }, { cookie: admin }));
  assert.equal(r.status, 201, await r.clone().text());
  return (await json(r)).package as { id: string; price: number };
}
const buy = (packageId: string, over: Record<string, unknown> = {}) =>
  dpRoute.POST(req("POST", "/api/daypass", { packageId, date: day(5), name: "علی رضایی", phone: P1, ...over }));
const verify = (serial: string, phone: string, code: string) =>
  verifyRoute.POST(req("POST", "/api/reservations/verify", { serial, phone, code }));
const start = (serial: string, phone: string) => payStart.POST(req("POST", "/api/payments/start", { serial, phone }));
const back = (pid: string, query = "status=ok") => callback.GET(new Request(`http://localhost/api/payments/callback?pid=${pid}&${query}`));
const staffHourly = (cookie: string, over: Record<string, unknown>) =>
  adminRes.POST(req("POST", "/x", { tier: "pc", seatCount: 1, date: day(5), startHour: A, hours: 1, name: "تلفنی", phone: "", note: "", ...over }, { cookie }));
const staffDaypass = (cookie: string, over: Record<string, unknown>) =>
  adminRes.POST(req("POST", "/x", { kind: "daypass", date: day(5), name: "تلفنی", phone: "", note: "", ...over }, { cookie }));
const row = async (serial: string) => (await (await db()).query("SELECT * FROM reservations WHERE serial = $1 ORDER BY created_at DESC LIMIT 1", [serial])).rows[0];

// buys, verifies the code, returns the booking waiting for payment
async function awaitingPayment(packageId: string, phone = P1, date = day(5)) {
  const b = await buy(packageId, { phone, date });
  assert.equal(b.status, 201, await b.clone().text());
  const serial = (await json(b)).reservation.serial as string;
  const v = await verify(serial, phone, lastOtpCode(fakes.sent));
  assert.equal(v.status, 200, await v.clone().text());
  return serial;
}

// ------------------------------------------------------------------------------------------------ packages
test("packages: admin only, validated, editable, deletable", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const mgr = await signIn("mgr", "mgr-pass-1");
  assert.equal((await pkgList.GET(req("GET", "/x"))).status, 401);
  assert.equal((await pkgList.GET(req("GET", "/x", undefined, { cookie: mgr }))).status, 403);
  assert.equal((await pkgList.POST(req("POST", "/x", { name: "x", startHour: A, endHour: B, price: 1000, tierIds: ["pc"] }, { cookie: mgr }))).status, 403);

  const bad = async (over: Record<string, unknown>, field: string) => {
    const r = await pkgList.POST(req("POST", "/x", { name: "n", startHour: A, endHour: B, price: 1000, tierIds: ["pc"], ...over }, { cookie: admin }));
    assert.equal(r.status, 400, JSON.stringify(over));
    assert.equal((await json(r)).field, field);
  };
  await bad({ endHour: A }, "endHour");
  await bad({ price: 0 }, "price");
  await bad({ tierIds: ["ghost"] }, "tierIds");
  await bad({ startHour: SITE.openHour - 1 }, "startHour");

  const p = await mkPackage(admin, { price: "۵۵۰٬۰۰۰" });
  assert.equal(p.price, 550000);
  const listed = (await json(await pkgList.GET(req("GET", "/x", undefined, { cookie: admin })))).packages;
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0].tierIds, ["pc", "ps5"]);

  const patch = (body: unknown) => pkgItem.PATCH(req("PATCH", "/x", body, { cookie: admin }), { params: { id: p.id } });
  assert.equal((await patch({ price: 600000 })).status, 200);
  assert.equal((await patch({})).status, 400);
  assert.equal((await patch({ startHour: B + 1, endHour: B + 1 })).status, 400, "the merged window must be valid");
  assert.equal((await patch({ endHour: A - 1 })).status, 400, "the end cannot move before the stored start");
  assert.equal((await pkgItem.PATCH(req("PATCH", "/x", { price: 1 }, { cookie: admin }), { params: { id: "00000000-0000-4000-8000-000000000000" } })).status, 404);
  assert.equal((await patch({ active: false })).status, 200);
  assert.equal((await pkgItem.DELETE(req("DELETE", "/x", undefined, { cookie: mgr }), { params: { id: p.id } })).status, 403);
  assert.equal((await pkgItem.DELETE(req("DELETE", "/x", undefined, { cookie: admin }), { params: { id: p.id } })).status, 200);
  assert.equal((await pkgItem.DELETE(req("DELETE", "/x", undefined, { cookie: admin }), { params: { id: p.id } })).status, 404);
});

// ------------------------------------------------------------------------------------------------ availability
test("availability: checked on EVERY tier of the package, for the whole window", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const both = await mkPackage(admin, { name: "هر دو" });
  const pcOnly = await mkPackage(admin, { name: "فقط سیستم", tierIds: ["pc"], price: 300000 });
  const off = await mkPackage(admin, { name: "غیرفعال", active: false });

  const get = async (date: string, query = "") => json(await dpRoute.GET(req("GET", `/api/daypass?date=${date}${query}`)));
  let r = await get(day(5));
  assert.deepEqual(r.packages.map((p: any) => p.name), ["هر دو", "فقط سیستم"], "inactive packages are not offered");
  assert.ok(r.packages.every((p: any) => p.available));
  assert.equal(r.packages[0].price, 550000);
  assert.equal(r.packages[0].hours, 5);
  assert.deepEqual(r.packages[0].tiers.map((t: any) => t.id), ["pc", "ps5"]);
  void off;

  // both PS5 consoles taken for ONE hour in the middle of the window: "هر دو" is gone, the PC-only one stays
  assert.equal((await staffHourly(admin, { tier: "ps5", seatCount: 2, startHour: A + 2, hours: 1 })).status, 201);
  r = await get(day(5));
  assert.equal(r.packages.find((p: any) => p.id === both.id).available, false);
  assert.equal(r.packages.find((p: any) => p.id === both.id).reason, "FULL");
  assert.equal(r.packages.find((p: any) => p.id === pcOnly.id).available, true);
  // another date is unaffected
  assert.ok((await get(day(6))).packages.every((p: any) => p.available));
  // a booking right AFTER the window does not matter
  await (await db()).query("TRUNCATE payments, reservations");
  assert.equal((await staffHourly(admin, { tier: "ps5", seatCount: 2, startHour: B, hours: 1 })).status, 201);
  assert.equal((await get(day(5))).packages.find((p: any) => p.id === both.id).available, true);

  // past day, bad date, and the staff view needs a session
  assert.equal((await get(isoAddDays(businessNow().date, -1))).packages[0].reason, "PAST");
  assert.equal((await dpRoute.GET(req("GET", "/api/daypass?date=banana"))).status, 400);
  assert.equal((await dpRoute.GET(req("GET", `/api/daypass?date=${day(5)}&staff=1`))).status, 401);
  assert.equal((await dpRoute.GET(req("GET", `/api/daypass?date=${day(5)}&staff=1`, undefined, { cookie: admin }))).status, 200);
  // an inactive tier makes the package unavailable (and hidden)
  await (await db()).query("UPDATE system_tiers SET is_active = FALSE WHERE id = 'ps5'");
  try {
    const { invalidateTiers } = await import("../lib/storage/tierRegistry");
    invalidateTiers();
    const hidden = await get(day(5));
    assert.deepEqual(hidden.packages.map((p: any) => p.name), ["فقط سیستم"]);
  } finally {
    await (await db()).query("UPDATE system_tiers SET is_active = TRUE WHERE id = 'ps5'");
    (await import("../lib/storage/tierRegistry")).invalidateTiers();
  }
});

// ------------------------------------------------------------------------------------------------ the purchase
test("buying online: code -> payment -> confirmed; devices of BOTH tiers are held; everything is notified once", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin);

  const b = await buy(pkg.id, { expectedTotal: 550000 });
  assert.equal(b.status, 201);
  const created = (await json(b)).reservation;
  assert.equal(created.kind, "daypass");
  assert.equal(created.total, 550000);
  assert.equal(created.status, "pending");
  assert.deepEqual(created.tiers, ["pc", "ps5"]);
  assert.equal(created.startHour, A);
  assert.equal(created.hours, 5);
  assert.equal(created.seatCount, 1);
  assert.ok(fakes.sent.some((s) => s.to === P1 && s.text.includes("رزرو daypass")), "the code text names the daypass");

  // not payable before the phone is verified
  assert.equal((await start(created.serial, P1)).status, 409);
  const wrong = await verify(created.serial, P1, "000000" === lastOtpCode(fakes.sent) ? "111111" : "000000");
  assert.equal(wrong.status, 400);

  const v = await verify(created.serial, P1, lastOtpCode(fakes.sent));
  assert.equal(v.status, 200);
  const verified = await json(v);
  assert.deepEqual(verified.payment, { required: true });
  assert.equal((await row(created.serial)).status, "awaiting_payment");
  assert.equal(fakes.sent.filter((s) => s.to === "09120000111").length, 0, "management is told only after the payment");
  assert.equal((await verify(created.serial, P1, "123456")).status, 409, "verifying twice says: pay now");

  // the devices are held while waiting
  const admin2 = admin;
  assert.equal((await staffHourly(admin2, { tier: "ps5", seatCount: 2, startHour: A, hours: 1 })).status, 409, "one ps5 is held by the daypass, so two do not fit");
  assert.equal((await staffHourly(admin2, { tier: "ps5", seatCount: 1, startHour: A, hours: 1 })).status, 201, "one still does");

  const s = await start(created.serial, P1);
  assert.equal(s.status, 200);
  const started = await json(s);
  assert.equal(started.amount, 550000);
  assert.match(started.redirectUrl, /^\/pay\/fake\//);
  assert.ok(started.payBy);

  // the customer pays at the (fake) gateway and comes back
  const done = await back(started.paymentId, "status=ok");
  assert.equal(done.status, 303);
  assert.equal(new URL(done.headers.get("location")!).pathname, `/reserve/payment/${started.paymentId}`);
  const r = await row(created.serial);
  assert.equal(r.status, "confirmed");
  assert.equal(r.payment_status, "paid");
  assert.equal(Number(r.total), 550000);
  const payment = await getPaymentStore().get(started.paymentId);
  assert.equal(payment?.status, "paid");
  assert.match(payment?.refId ?? "", /^FAKE-/);
  assert.ok(payment?.paidAt);
  assert.equal(fakes.sent.filter((s) => s.to === "09120000111" && s.text.includes("daypass")).length, 1);
  assert.equal(fakes.sent.filter((s) => s.to === P1 && s.text.includes("تأیید شد")).length, 1, "the customer gets a confirmation");

  // the browser replays the callback (refresh, back button, second tab): nothing happens twice
  await back(started.paymentId, "status=ok");
  await back(started.paymentId, "status=ok");
  assert.equal(fakes.sent.filter((s) => s.to === "09120000111").length, 1);
  assert.equal((await (await db()).query("SELECT 1 FROM payments")).rowCount, 1);
  assert.equal((await row(created.serial)).status, "confirmed");
  // ... and after confirmation there is nothing left to pay
  assert.equal((await start(created.serial, P1)).status, 409);
});

test("a failed or cancelled payment keeps the booking waiting; paying again works", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin);
  const serial = await awaitingPayment(pkg.id);

  const first = await json(await start(serial, P1));
  await back(first.paymentId, "status=failed");
  assert.equal((await getPaymentStore().get(first.paymentId))?.status, "failed");
  assert.equal((await row(serial)).status, "awaiting_payment");
  assert.equal((await row(serial)).payment_status, "pending");

  // a failed payment cannot be revived by replaying a "success" callback
  await back(first.paymentId, "status=ok");
  assert.equal((await row(serial)).status, "awaiting_payment");

  const second = await json(await start(serial, P1));
  assert.notEqual(second.paymentId, first.paymentId);
  await back(second.paymentId, "status=ok");
  assert.equal((await row(serial)).status, "confirmed");
});

test("tampering: wrong phone, hourly bookings, fake callbacks, unknown payments, a changed price", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin);

  assert.equal((await buy(pkg.id, { expectedTotal: 1 })).status, 409, "a stale or tampered total is refused");
  assert.equal((await json(await buy(pkg.id, { expectedTotal: 1 }))).code, "PRICE_CHANGED");
  assert.equal((await buy(pkg.id, { total: 1, price: 1, pricePerSeat: 1 })).status, 201, "price fields in the body are simply ignored");
  assert.equal((await row((await (await db()).query("SELECT serial FROM reservations")).rows[0].serial)).total, "550000");

  assert.equal((await buy("nope")).status, 400);
  assert.equal((await buy("00000000-0000-4000-8000-000000000000")).status, 404);
  assert.equal((await buy(pkg.id, { date: isoAddDays(businessNow().date, -1) })).status, 400);
  assert.equal((await buy(pkg.id, { website: "http://spam.example" })).status, 400, "honeypot");
  assert.equal((await dpRoute.POST(req("POST", "/api/daypass", { packageId: pkg.id, date: day(5), name: "x", phone: P1 }, { origin: "http://evil.example" }))).status, 403);
  fakes.failSms(true);
  assert.equal((await buy(pkg.id, { phone: P3 })).status, 503);
  fakes.failSms(false);
  assert.equal((await (await db()).query("SELECT 1 FROM reservations WHERE phone = $1 AND status = 'pending'", [P3])).rowCount, 0, "no code, no held devices");

  const serial = await awaitingPayment(pkg.id, P2);
  assert.equal((await start(serial, P3)).status, 410, "another phone cannot start this payment");
  assert.equal((await start("0000", P2)).status, 410);
  assert.equal((await start("abc", P2)).status, 400);

  // an hourly booking has nothing to pay for
  const hourly = await publicReservations.POST(req("POST", "/api/reservations", { tier: "pc", seatCount: 1, date: day(6), startHour: A, hours: 1, name: "علی", phone: P4 }));
  assert.equal(hourly.status, 201);
  assert.equal((await start((await json(hourly)).reservation.serial, P4)).status, 410);

  // callbacks that were never issued by us
  assert.equal((await back("00000000-0000-4000-8000-000000000000")).status, 303);
  assert.equal(new URL((await back("garbage")).headers.get("location")!).pathname, "/reserve");
  const bookings = (await (await db()).query("SELECT status FROM reservations WHERE serial = $1", [serial])).rows;
  assert.equal(bookings[0].status, "awaiting_payment");
});

test("provider 'manual': no gateway; staff confirm the payment in the dashboard", async () => {
  process.env.PAYMENT_PROVIDER = "manual";
  process.env.PAYMENT_MANUAL_INSTRUCTIONS = "کارت‌به‌کارت به شماره ۶۰۳۷";
  const admin = await signIn("boss", "boss-pass-1");
  const mgr = await signIn("mgr", "mgr-pass-1");
  const pkg = await mkPackage(admin);
  const serial = await awaitingPayment(pkg.id);

  const s = await json(await start(serial, P1));
  assert.equal(s.redirectUrl, null);
  assert.match(s.manual.instructions, /6037|۶۰۳۷/);
  const again = await json(await start(serial, P1));
  assert.equal(again.paymentId, s.paymentId, "the open manual payment is reused");
  // a browser callback can never settle a manual payment
  await back(s.paymentId, "status=ok");
  assert.equal((await row(serial)).status, "awaiting_payment");

  const id = (await row(serial)).id as string;
  const pay = (cookie: string | undefined, action: string) =>
    adminPay.POST(req("POST", "/x", { action }, cookie ? { cookie } : {}), { params: { id } });
  assert.equal((await pay(undefined, "mark_paid")).status, 401);
  assert.equal((await pay(mgr, "mark_paid")).status, 200, "a manager can record a payment");
  const r = await row(serial);
  assert.equal(r.status, "confirmed");
  assert.equal(r.payment_status, "paid");
  assert.equal((await pay(admin, "mark_paid")).status, 409, "already paid");
  assert.equal((await pay(admin, "nonsense")).status, 400);
  assert.equal((await pay(mgr, "mark_refunded")).status, 403, "refunds are admin only");
  assert.equal((await pay(admin, "mark_refunded")).status, 200);
  const refunded = await row(serial);
  assert.equal(refunded.status, "cancelled", "a refunded daypass is void: its devices are free again");
  assert.equal(refunded.payment_status, "refunded");
  assert.ok((await (await db()).query("SELECT 1 FROM payments WHERE status = 'refunded'")).rowCount);
  delete process.env.PAYMENT_MANUAL_INSTRUCTIONS;
});

test("an unconfigured gateway is reported, not faked", async () => {
  process.env.PAYMENT_PROVIDER = "zarinpal";
  delete process.env.ZARINPAL_MERCHANT_ID;
  const admin = await signIn("boss", "boss-pass-1");
  const serial = await awaitingPayment((await mkPackage(admin)).id);
  const s = await start(serial, P1);
  assert.equal(s.status, 503);
  assert.equal((await json(s)).code, "GATEWAY_UNAVAILABLE");
  assert.equal((await row(serial)).status, "awaiting_payment");
});

// ------------------------------------------------------------------------------------------------ deadlines
test("an unpaid booking expires and frees its devices; a LATE payment revives it or is flagged for a refund", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin);
  const serial = await awaitingPayment(pkg.id);
  const s = await json(await start(serial, P1));

  const pool = await db();
  await pool.query("UPDATE reservations SET payment_expires_at = now() - interval '1 minute' WHERE serial = $1", [serial]);
  assert.equal((await getStore().getById((await row(serial)).id))?.status, "expired", "the sweep expires it");
  assert.equal((await staffHourly(admin, { tier: "ps5", seatCount: 2, startHour: A, hours: 1 })).status, 201, "its devices are free again");
  await pool.query("TRUNCATE payments RESTART IDENTITY CASCADE").catch(() => undefined);
});

test("late payment: revived when the devices are still free", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin);
  const serial = await awaitingPayment(pkg.id);
  const s = await json(await start(serial, P1));
  const pool = await db();
  await pool.query("UPDATE reservations SET payment_expires_at = now() - interval '1 minute' WHERE serial = $1", [serial]);
  await getStore().getById((await row(serial)).id); // sweep
  assert.equal((await row(serial)).status, "expired");

  await back(s.paymentId, "status=ok");
  const r = await row(serial);
  assert.equal(r.status, "confirmed");
  assert.equal(r.payment_status, "paid");
  assert.equal(r.serial_active, true);
});

test("late payment: devices taken meanwhile -> the booking stays expired and is flagged 'refund_needed'", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin);
  const serial = await awaitingPayment(pkg.id);
  const s = await json(await start(serial, P1));
  const pool = await db();
  await pool.query("UPDATE reservations SET payment_expires_at = now() - interval '1 minute' WHERE serial = $1", [serial]);
  await getStore().getById((await row(serial)).id);
  // somebody else books both consoles in the window
  assert.equal((await staffHourly(admin, { tier: "ps5", seatCount: 2, startHour: A, hours: 5 })).status, 201);

  await back(s.paymentId, "status=ok");
  const r = await row(serial);
  assert.equal(r.status, "expired");
  assert.equal(r.payment_status, "refund_needed");
  assert.equal((await getPaymentStore().get(s.paymentId))?.status, "paid", "the money really was received");

  // the public result page data says so, and the dashboard can record the refund
  const id = r.id as string;
  const refund = await adminPay.POST(req("POST", "/x", { action: "mark_refunded" }, { cookie: admin }), { params: { id } });
  assert.equal(refund.status, 200);
  assert.equal((await row(serial)).payment_status, "refunded");
});

// ------------------------------------------------------------------------------------------------ capacity
test("capacity is shared with hourly bookings, and only as many daypasses are sold as there are devices of EVERY tier", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin); // pc (10) + ps5 (2)

  // two daypasses take both consoles
  const s1 = await awaitingPayment(pkg.id, P1);
  const s2 = await awaitingPayment(pkg.id, P2);
  // the third customer is refused although PCs are plentiful
  const third = await buy(pkg.id, { phone: P3 });
  assert.equal(third.status, 409);
  assert.match((await json(third)).error, /ظرفیت|رزرو/);
  // pcs: 8 of 10 are still free for hourly bookings in the same window
  assert.equal((await staffHourly(admin, { tier: "pc", seatCount: 8, startHour: A, hours: 5 })).status, 201);
  assert.equal((await staffHourly(admin, { tier: "pc", seatCount: 1, startHour: A + 1, hours: 1 })).status, 409);
  // paying does not change anything about capacity
  for (const [serial, phone] of [[s1, P1], [s2, P2]] as const) {
    const st = await json(await start(serial, phone));
    await back(st.paymentId);
    assert.equal((await row(serial)).status, "confirmed");
  }
  assert.equal((await staffHourly(admin, { tier: "ps5", seatCount: 1, startHour: A + 4, hours: 1 })).status, 409);
  // outside the window the devices are free
  assert.equal((await staffHourly(admin, { tier: "ps5", seatCount: 2, startHour: B, hours: 1 })).status, 201);
  // the hourly availability endpoint counts the daypasses too
  const avail = await json(await publicReservations.GET(req("GET", `/api/reservations?date=${day(5)}&tier=ps5`)));
  assert.equal(avail.capacity, 2);
});

test("many customers racing for the last devices: exactly as many daypasses as fit", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin);
  const phones = Array.from({ length: 7 }, (_, i) => `0912555000${i}`);
  const results = await Promise.all(phones.map((phone) => buy(pkg.id, { phone })));
  const ok = results.filter((r) => r.status === 201).length;
  assert.equal(ok, 2, "two consoles = two daypasses");
  assert.equal(results.filter((r) => r.status === 409).length, 5);
});

test("a package of only PCs does not touch consoles and vice versa", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pcOnly = await mkPackage(admin, { tierIds: ["pc"], name: "pc" });
  const psOnly = await mkPackage(admin, { tierIds: ["ps5"], name: "ps", price: 200000 });
  for (let i = 0; i < 2; i++) assert.equal((await buy(psOnly.id, { phone: `0912666000${i}` })).status, 201);
  assert.equal((await buy(psOnly.id, { phone: P3 })).status, 409);
  assert.equal((await buy(pcOnly.id, { phone: P3 })).status, 201, "consoles are full but PCs are not");
});

// ------------------------------------------------------------------------------------------------ staff
test("staff: daypass by phone (paid / unpaid), edit, guarded status changes, rights", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const mgr = await signIn("mgr", "mgr-pass-1");
  const pkg = await mkPackage(admin);

  const paid = await staffDaypass(mgr, { packageId: pkg.id, name: "مشتری حضوری" });
  assert.equal(paid.status, 201, await paid.clone().text());
  const p = (await json(paid)).reservation;
  assert.equal(p.status, "confirmed");
  assert.equal(p.kind, "daypass");
  assert.equal(p.source, "phone");
  assert.equal(p.paymentStatus, "paid");
  assert.equal(p.total, 550000);
  assert.equal(p.paymentExpiresAt, null);
  const rec = (await (await db()).query("SELECT provider, status, amount FROM payments WHERE reservation_id = $1", [p.id])).rows;
  assert.deepEqual(rec.map((x) => [x.provider, x.status, Number(x.amount)]), [["admin", "paid", 550000]]);

  const unpaid = await staffDaypass(admin, { packageId: pkg.id, name: "منتظر پول", paid: false });
  const u = (await json(unpaid)).reservation;
  assert.equal(u.status, "awaiting_payment");
  assert.equal(u.paymentStatus, "pending");
  assert.equal((await staffDaypass(admin, { packageId: pkg.id, name: "سوم" })).status, 409, "both consoles are taken now");

  const patch = (id: string, body: unknown, cookie = admin) =>
    adminResItem.PATCH(req("PATCH", "/x", body, { cookie }), { params: { id } });
  // an unpaid daypass cannot be 'confirmed' with a bare status change
  const bare = await patch(u.id, { status: "confirmed" });
  assert.equal(bare.status, 409);
  assert.equal((await json(bare)).code, "PAYMENT_REQUIRED");
  // editing: only the date and the customer details move; package, window and price stay
  const edit = await patch(u.id, { kind: "daypass", date: day(7), name: "نام جدید", phone: "09127777777", note: "یادداشت" });
  assert.equal(edit.status, 200, await edit.clone().text());
  const edited = (await json(edit)).reservation;
  assert.equal(edited.date, day(7));
  assert.equal(edited.name, "نام جدید");
  assert.equal(edited.startHour, A);
  assert.equal(edited.total, 550000);
  assert.equal((await patch(u.id, { kind: "daypass", date: "nope", name: "x" })).status, 400);
  // moving it onto a full date is refused
  const dayWithTwo = day(7);
  assert.equal((await staffDaypass(admin, { packageId: pkg.id, name: "aa", date: dayWithTwo })).status, 201);
  assert.equal((await patch(p.id, { kind: "daypass", date: dayWithTwo, name: "مشتری حضوری" })).status, 409);

  // recording the payment confirms it
  const id = u.id as string;
  assert.equal((await adminPay.POST(req("POST", "/x", { action: "mark_paid" }, { cookie: mgr }), { params: { id } })).status, 200);
  assert.equal((await (await db()).query("SELECT status, payment_status FROM reservations WHERE id = $1", [id])).rows[0].status, "confirmed");
  // cancelling frees the devices (status change keeps working for daypass)
  assert.equal((await patch(id, { status: "cancelled" })).status, 200);

  // the hourly flow is untouched by all this
  const hourly = await staffHourly(admin, { tier: "pc", seatCount: 2, startHour: A + 10 > SITE.closeHour - 1 ? A : A + 10, hours: 1, date: day(9) });
  assert.equal(hourly.status, 201);
  assert.equal((await json(hourly)).reservation.kind ?? "hourly", "hourly");
  // errors
  assert.equal((await staffDaypass(admin, { packageId: "00000000-0000-4000-8000-000000000000" })).status, 404);
  assert.equal((await staffDaypass(admin, { packageId: pkg.id, name: "" })).status, 400);
  assert.equal((await adminRes.POST(req("POST", "/x", { kind: "daypass", packageId: pkg.id, date: day(5), name: "x" }))).status, 401);
});

test("the admin list shows daypass bookings under every tier they hold", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const pkg = await mkPackage(admin);
  await staffDaypass(admin, { packageId: pkg.id, name: "الف" });
  await staffHourly(admin, { tier: "pc", seatCount: 1, startHour: SITE.openHour, hours: 1, name: "بب" });
  const list = async (tier: string) =>
    (await json(await adminRes.GET(req("GET", `/api/admin/reservations?date=${day(5)}&tier=${tier}`, undefined, { cookie: admin })))).reservations.map((r: any) => r.name).sort();
  assert.deepEqual(await list("ps5"), ["الف"]);
  assert.deepEqual(await list("pc"), ["الف", "بب"]);
});
