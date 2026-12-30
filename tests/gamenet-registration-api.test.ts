// End-to-end tests of event registration (real route handlers, real PostgreSQL via
// TEST_DATABASE_URL, fake SMS like tests/api.test.ts).
import test from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_SECRET = "z".repeat(40);
process.env.ADMIN_USERNAME = "boss";
process.env.ADMIN_PASSWORD = "boss-pass-1";
process.env.MANAGER_USERNAME = "mgr";
process.env.MANAGER_PASSWORD = "mgr-pass-1";
process.env.MANAGEMENT_NOTIFY_PHONE = "09120000111";
delete process.env.NODE_ENV;
delete process.env.TRUST_PROXY;

const { initTestDb, cleanContent, cleanDb, db } = await import("./helpers");
await initTestDb();
const { installFakes, lastOtpCode } = await import("./helpers/fakes");
const fakes = installFakes();

const login = await import("../app/api/admin/login/route");
const content = await import("../app/api/admin/gamenet/[resource]/route");
const regRoute = await import("../app/api/gamenet/events/[id]/register/route");
const verifyRoute = await import("../app/api/gamenet/events/[id]/register/verify/route");
const resendRoute = await import("../app/api/gamenet/events/[id]/register/resend/route");
const adminRegs = await import("../app/api/admin/gamenet/[resource]/[id]/registrations/route");
const adminReg = await import("../app/api/admin/gamenet/[resource]/[id]/registrations/[rid]/route");
const { getGamenetContent } = await import("../lib/gamenet/content");
const { resetAll } = await import("../lib/rateLimit");
const { OTP } = await import("../lib/config");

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

const future = () => new Date(Date.now() + 5 * 24 * 3600_000).toISOString();
async function makeEvent(over: Record<string, unknown> = {}): Promise<string> {
  const admin = await signIn("boss", "boss-pass-1");
  const res = await content.POST(
    req("POST", "/api/admin/gamenet/events", {
      gameName: "Valorant", title: "جام ولورانت", description: "توضیح", startAt: future(), capacityTotal: 2, ...over,
    }, { cookie: admin }),
    { params: { resource: "events" } }
  );
  assert.equal(res.status, 201, await res.clone().text());
  return (await json(res)).item.id;
}

const P1 = "09121111111", P2 = "09122222222", P3 = "09123333333";
const register = (id: string, over: Record<string, unknown> = {}) =>
  regRoute.POST(req("POST", `/api/gamenet/events/${id}/register`, { name: "علی رضایی", phone: P1, teamName: "آلفا", ...over }), { params: { id } });
const verify = (id: string, body: Record<string, unknown>) =>
  verifyRoute.POST(req("POST", `/api/gamenet/events/${id}/register/verify`, body), { params: { id } });
const resend = (id: string, body: Record<string, unknown>) =>
  resendRoute.POST(req("POST", `/api/gamenet/events/${id}/register/resend`, body), { params: { id } });

// Registers and returns { registrationId, code } (the code is read from the fake SMS outbox).
async function signUp(id: string, phone: string, extra: Record<string, unknown> = {}) {
  const res = await register(id, { phone, ...extra });
  assert.equal(res.status, 201, await res.clone().text());
  const body = await json(res);
  return { registrationId: body.registration.id as string, code: lastOtpCode(fakes.sent), phone };
}
const confirm = async (id: string, r: { registrationId: string; code: string; phone: string }) => {
  const res = await verify(id, { phone: r.phone, registrationId: r.registrationId, code: r.code });
  assert.equal(res.status, 200, await res.clone().text());
};
const publicEvent = async (id: string) => (await getGamenetContent()).events.find((e) => e.id === id);

test.beforeEach(async () => {
  await cleanContent();
  await cleanDb();
  resetAll();
  fakes.sent.length = 0;
  fakes.failSms(false);
});

test("register → SMS code → confirmed: holds a place, shows publicly, notifies management", async () => {
  const id = await makeEvent();
  assert.equal((await publicEvent(id))?.canRegister, true);

  const res = await register(id);
  assert.equal(res.status, 201);
  const body = await json(res);
  assert.equal(body.registration.status, "pending");
  assert.ok(body.otp.expiresInSec > 0);
  assert.equal("phone" in body.registration, false, "the public response never echoes personal data");
  assert.ok(fakes.sent.some((s) => s.to === P1 && s.text.includes("ثبت‌نام مسابقه")));
  assert.equal((await publicEvent(id))?.capacityFilled, 1, "a pending registration already holds its place");

  const code = lastOtpCode(fakes.sent);
  const bad = await verify(id, { phone: P1, registrationId: body.registration.id, code: code === "000000" ? "111111" : "000000" });
  assert.equal(bad.status, 400);
  assert.equal((await json(bad)).code, "OTP_INVALID");

  const ok = await verify(id, { phone: P1, registrationId: body.registration.id, code });
  assert.equal(ok.status, 200);
  assert.equal((await json(ok)).registration.status, "confirmed");
  assert.ok(fakes.sent.some((s) => s.to === "09120000111" && s.text.includes("ثبت‌نام جدید") && s.text.includes("جام ولورانت")), "management is texted");
  assert.equal((await publicEvent(id))?.capacityFilled, 1);

  // the same code cannot be used twice; the same phone cannot register twice
  assert.equal((await verify(id, { phone: P1, registrationId: body.registration.id, code })).status, 410);
  const again = await register(id);
  assert.equal(again.status, 409);
  assert.equal((await json(again)).code, "ALREADY_REGISTERED");
});

test("capacity: the last place goes to exactly one person; a lapsed hold frees it", async () => {
  const id = await makeEvent({ capacityTotal: 2 });
  const a = await signUp(id, P1);
  await confirm(id, a);
  await signUp(id, P2); // pending: holds the last place

  const full = await register(id, { phone: P3 });
  assert.equal(full.status, 409);
  assert.equal((await json(full)).code, "FULL");
  const ev = await publicEvent(id);
  assert.equal(ev?.status, "full");
  assert.equal(ev?.canRegister, false);

  // P2 never verifies: once the hold passes, the place is free again
  const pool = await db();
  await pool.query("UPDATE gamenet_event_registrations SET expires_at = now() - interval '1 minute' WHERE phone = $1", [P2]);
  assert.equal((await publicEvent(id))?.capacityFilled, 1, "a lapsed pending registration no longer counts");
  const c = await signUp(id, P3);
  await confirm(id, c);
  assert.equal((await publicEvent(id))?.status, "full");
});

test("12 people race for 3 places: exactly 3 win", async () => {
  const id = await makeEvent({ capacityTotal: 3 });
  const phones = Array.from({ length: 12 }, (_, i) => `0912000${String(i).padStart(4, "0")}`);
  const results = await Promise.all(phones.map((phone) => register(id, { phone })));
  const statuses = results.map((r) => r.status).sort();
  assert.equal(statuses.filter((s) => s === 201).length, 3, JSON.stringify(statuses));
  assert.equal(statuses.filter((s) => s === 409).length, 9);
});

test("manual (walk-in) places count against the capacity", async () => {
  const id = await makeEvent({ capacityTotal: 2, capacityFilled: 1 });
  await signUp(id, P1);
  const res = await register(id, { phone: P2 });
  assert.equal(res.status, 409);
  assert.equal((await publicEvent(id))?.capacityFilled, 2);
});

test("wrong codes: after OTP.maxAttempts the registration is dropped and its place released", async () => {
  const id = await makeEvent({ capacityTotal: 1 });
  const a = await signUp(id, P1);
  const wrong = a.code === "999999" ? "888888" : "999999";
  let last: Response | null = null;
  for (let i = 0; i < OTP.maxAttempts; i++) last = await verify(id, { phone: P1, registrationId: a.registrationId, code: wrong });
  assert.equal(last?.status, 410);
  assert.equal((await json(last as Response)).code, "OTP_EXHAUSTED");
  assert.equal((await publicEvent(id))?.capacityFilled, 0);
  // even the right code is useless now
  assert.equal((await verify(id, { phone: P1, registrationId: a.registrationId, code: a.code })).status, 410);
  // and the person can try again from scratch
  const again = await signUp(id, P1);
  await confirm(id, again);
});

test("resend: a new code replaces the old one; the registration id and phone must match", async () => {
  const id = await makeEvent();
  const a = await signUp(id, P1);
  const oldCode = a.code;
  const r = await resend(id, { phone: P1, registrationId: a.registrationId });
  assert.equal(r.status, 200);
  const newCode = lastOtpCode(fakes.sent);
  if (newCode !== oldCode) assert.equal((await verify(id, { phone: P1, registrationId: a.registrationId, code: oldCode })).status, 400);
  assert.equal((await resend(id, { phone: P2, registrationId: a.registrationId })).status, 410, "another phone cannot use this registration");
  assert.equal((await verify(id, { phone: P2, registrationId: a.registrationId, code: newCode })).status, 410);
  await confirm(id, { registrationId: a.registrationId, code: newCode, phone: P1 });
  assert.equal((await resend(id, { phone: P1, registrationId: a.registrationId })).status, 410, "already confirmed: nothing to resend");
});

test("retrying while still pending extends the hold and sends a fresh code (no second row, no second place)", async () => {
  const id = await makeEvent({ capacityTotal: 1 });
  await signUp(id, P1);
  const again = await register(id, { phone: P1, name: "نام اصلاح‌شده" });
  assert.equal(again.status, 200, "the visitor's own pending place never blocks them");
  const pool = await db();
  const { rows } = await pool.query("SELECT name FROM gamenet_event_registrations WHERE phone = $1", [P1]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "نام اصلاح‌شده");
});

test("events that cannot take registrations: closed, finished, hidden, link-type, already started", async () => {
  const closed = await makeEvent({ status: "closed" });
  const finished = await makeEvent({ status: "finished" });
  const hidden = await makeEvent({ isActive: false });
  const link = await makeEvent({ registration: "link", buttonLink: "https://forms.example.com/x" });
  const started = await makeEvent({ startAt: new Date(Date.now() - 3600_000).toISOString() });
  for (const [id, code] of [[closed, "NOT_OPEN"], [finished, "NOT_OPEN"], [hidden, "NOT_OPEN"], [link, "NOT_OPEN"], [started, "STARTED"]] as const) {
    const res = await register(id);
    assert.equal(res.status, 409, code);
    assert.equal((await json(res)).code, code);
  }
  assert.equal((await publicEvent(started))?.status, "closed", "a started event shows as closed even if the admin forgot");
  assert.equal(fakes.sent.length, 0, "no SMS is sent for a refused registration");
  assert.equal((await register("00000000-0000-4000-8000-000000000000", { phone: P2 })).status, 404); // other phone: P1's SMS quota is used up above
  assert.equal((await register("not-a-uuid")).status, 404);
});

test("input and abuse guards: validation, honeypot, cross-site, SMS outage, per-phone SMS limit", async () => {
  const id = await makeEvent({ capacityTotal: 5 });
  const bad = await register(id, { phone: "123" });
  assert.equal(bad.status, 400);
  assert.equal((await json(bad)).field, "phone");
  assert.equal((await register(id, { name: "" })).status, 400);
  assert.equal((await register(id, { website: "http://spam.example" })).status, 400);
  const cross = await regRoute.POST(req("POST", `/api/gamenet/events/${id}/register`, { name: "علی", phone: P1 }, { origin: "http://evil.example" }), { params: { id } });
  assert.equal(cross.status, 403);
  assert.equal((await publicEvent(id))?.capacityFilled, 0, "nothing was created by the refused requests");

  fakes.failSms(true);
  const noSms = await register(id);
  assert.equal(noSms.status, 503);
  fakes.failSms(false);
  assert.equal((await publicEvent(id))?.capacityFilled, 0, "when the code cannot be sent no place stays held");

  // 5 SMS per phone per 10 minutes (shared limit): the 6th is refused
  let last: Response | null = null;
  for (let i = 0; i < 6; i++) last = await register(id, { phone: P2 });
  assert.equal(last?.status, 429);
});

test("admin: lists registrations (admin only) and can cancel one, which frees the place", async () => {
  const id = await makeEvent({ capacityTotal: 1 });
  const a = await signUp(id, P1, { teamName: "تیم آلفا" });
  await confirm(id, a);
  assert.equal((await register(id, { phone: P2 })).status, 409);

  const listReq = (cookie?: string) =>
    adminRegs.GET(req("GET", `/api/admin/gamenet/events/${id}/registrations`, undefined, cookie ? { cookie } : {}), { params: { resource: "events", id } });
  assert.equal((await listReq()).status, 401);
  assert.equal((await listReq(await signIn("mgr", "mgr-pass-1"))).status, 403);
  const admin = await signIn("boss", "boss-pass-1");
  const list = (await json(await listReq(admin))).registrations;
  assert.equal(list.length, 1);
  assert.equal(list[0].phone, P1);
  assert.equal(list[0].teamName, "تیم آلفا");
  assert.equal(list[0].status, "confirmed");
  const wrongResource = await adminRegs.GET(req("GET", "/x", undefined, { cookie: admin }), { params: { resource: "news", id } });
  assert.equal(wrongResource.status, 404);

  const cancel = (rid: string, body: unknown, cookie = admin) =>
    adminReg.PATCH(req("PATCH", `/x`, body, { cookie }), { params: { resource: "events", id, rid } });
  assert.equal((await cancel(list[0].id, { status: "confirmed" })).status, 400, "only cancelling is supported");
  assert.equal((await cancel(list[0].id, { status: "cancelled" }, await signIn("mgr", "mgr-pass-1"))).status, 403);
  const done = await cancel(list[0].id, { status: "cancelled" });
  assert.equal(done.status, 200);
  assert.equal((await json(done)).registration.status, "cancelled");
  assert.equal((await cancel(list[0].id, { status: "cancelled" })).status, 404, "already cancelled");

  assert.equal((await publicEvent(id))?.capacityFilled, 0);
  const c = await signUp(id, P2);
  await confirm(id, c);
  assert.equal((await register(id, { phone: P1 })).status, 409, "the place was taken again, so the event is full");
});

test("admin content API exposes the counters and refuses to write them; deleting an event removes its registrations", async () => {
  const admin = await signIn("boss", "boss-pass-1");
  const id = await makeEvent({ capacityTotal: 5, capacityFilled: 1, spotsTaken: 99, registeredCount: 99 });
  const a = await signUp(id, P1);
  await confirm(id, a);
  await signUp(id, P2);
  const listed = (await json(await content.GET(req("GET", "/x", undefined, { cookie: admin }), { params: { resource: "events" } }))).items[0];
  assert.equal(listed.registeredCount, 2);
  assert.equal(listed.spotsTaken, 3);
  assert.equal(listed.capacityFilled, 1);

  const item = await import("../app/api/admin/gamenet/[resource]/[id]/route");
  assert.equal((await item.DELETE(req("DELETE", "/x", undefined, { cookie: admin }), { params: { resource: "events", id } })).status, 200);
  const pool = await db();
  assert.equal((await pool.query("SELECT 1 FROM gamenet_event_registrations")).rowCount, 0);
});
