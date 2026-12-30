// Pure tests (no database): daypass packages, availability, drafts and the payment adapters.
import "./helpers/testTiers";
import test from "node:test";
import assert from "node:assert/strict";
import { SITE, setTiers } from "../lib/config";
import { DEFAULT_TIERS } from "../lib/config";
import {
  BLOCKER_MESSAGES, NO_PACKAGE, checkWindow, daypassDraft, packageBlocker, packageFits, packageHours,
  parseDaypassBooking, parseDaypassEdit, parsePackageInput, tierNames,
} from "../lib/daypass";
import type { DaypassPackage } from "../lib/daypass";
import { canReserve, dailyOccupancy, occupiedTiers, occupiesTier } from "../lib/domain/reservation";
import type { Reservation } from "../lib/domain/reservation";
import { computeStats } from "../lib/domain/stats";
import { canTransition } from "../lib/domain/status";
import { fakeAllowed, holdMinutes, paymentProvider, siteBaseUrl } from "../lib/payments/config";
import { fakeGateway, manualGateway, zarinpalGateway } from "../lib/payments/gateways";
import { activeGateway, gatewayFor } from "../lib/payments/index";
import type { Payment } from "../lib/payments/types";
import { isoAddDays } from "../lib/time";
import type { NowInfo } from "../lib/time";
import { TEST_TIERS } from "./helpers/testTiers";

const OPEN = SITE.openHour;
const pkg = (over: Partial<DaypassPackage> = {}): DaypassPackage => ({
  id: "0b9a1f0e-1c5d-4e8a-9a55-3b1f2d6c7e11", name: "پکیج daypass", startHour: OPEN + 2, endHour: OPEN + 7, price: 550000,
  tierIds: ["pc", "ps5"], active: true, sortOrder: 1, ...over,
});
const NOW: NowInfo = { date: "2031-06-10", hour: 12, minute: 0, weekday: 2 } as NowInfo;
const DAY = "2031-06-12";

const res = (over: Partial<Reservation> = {}): Reservation => ({
  id: String(Math.random()), serial: "1234", tier: "pc", date: DAY, startHour: OPEN + 2, hours: 5, seatCount: 1, name: "x", phone: "09120000000",
  note: "", status: "confirmed", source: "phone", pricePerSeat: 1, total: 1, paymentExpiresAt: null, createdAt: "", updatedAt: "", ...over,
} as Reservation);

test("package input: name, window inside opening hours, ONE price, tiers (Persian digits accepted)", () => {
  const ok = parsePackageInput({ name: "  پکیج  ویژه ", startHour: String(OPEN + 2), endHour: OPEN + 7, price: "۵۵۰٬۰۰۰", tierIds: ["pc", "ps5", "pc"] }, "create");
  assert.ok(ok.ok);
  assert.equal(ok.value.name, "پکیج ویژه");
  assert.equal(ok.value.price, 550000);
  assert.deepEqual(ok.value.tierIds, ["pc", "ps5"], "duplicates are dropped");
  assert.equal(ok.value.active, true);

  const bad = (over: Record<string, unknown>, field: string) => {
    const r = parsePackageInput({ name: "n", startHour: OPEN, endHour: OPEN + 4, price: 1000, tierIds: ["pc"], ...over }, "create");
    assert.ok(!r.ok && r.field === field, JSON.stringify(over));
  };
  bad({ name: " " }, "name");
  bad({ name: "x".repeat(61) }, "name");
  bad({ startHour: OPEN - 1 }, "startHour");
  bad({ endHour: SITE.closeHour + 1 }, "endHour");
  bad({ startHour: "abc" }, "startHour");
  bad({ price: 0 }, "price");
  bad({ price: -5 }, "price");
  bad({ price: 1.5 }, "price");
  bad({ price: "" }, "price");
  bad({ price: 100_000_001 }, "price");
  bad({ tierIds: [] }, "tierIds");
  bad({ tierIds: "pc" }, "tierIds");
  bad({ tierIds: ["nope"] }, "tierIds");
  bad({ tierIds: [5] }, "tierIds");
  bad({ active: "yes" }, "active");

  const patch = parsePackageInput({ price: 600000 }, "update");
  assert.ok(patch.ok);
  assert.deepEqual(patch.value, { price: 600000 });
  assert.ok(parsePackageInput({}, "update").ok);
  const sneaky = parsePackageInput({ id: "x", sortOrder: 9 }, "update");
  assert.ok(sneaky.ok && Object.keys(sneaky.value).length === 0);

  assert.equal(checkWindow({ startHour: 14, endHour: 19 }), null);
  assert.equal(checkWindow({ startHour: 14, endHour: 14 })?.field, "endHour");
  assert.equal(checkWindow({ startHour: 15, endHour: 14 })?.field, "endHour");
  assert.equal(packageHours(pkg()), 5);
});

test("a package can only include tiers that can be booked (inactive ones are refused)", () => {
  try {
    setTiers(TEST_TIERS.map((t) => (t.id === "ps5" ? { ...t, active: false } : t)));
    const r = parsePackageInput({ name: "n", startHour: OPEN, endHour: OPEN + 4, price: 1000, tierIds: ["pc", "ps5"] }, "create");
    assert.ok(!r.ok && r.field === "tierIds");
  } finally {
    setTiers(TEST_TIERS);
  }
});

test("blockers: past day, window already started today (customers only), too far, inactive package/tier", () => {
  const p = pkg({ startHour: 14, endHour: 19 });
  assert.equal(packageBlocker(p, DAY, NOW), null);
  assert.equal(packageBlocker(p, "2031-06-09", NOW), "PAST");
  assert.equal(packageBlocker(p, "2031-06-10", NOW), null, "12:00 is before the 14:00 start");
  assert.equal(packageBlocker(p, "2031-06-10", { ...NOW, hour: 13 }), null, "today, window not started yet");
  assert.equal(packageBlocker(p, "2031-06-10", { ...NOW, hour: 14 }), "STARTED", "the start hour itself counts as started");
  assert.equal(packageBlocker(p, "2031-06-10", { ...NOW, hour: 16 }, true), null, "staff may sell today even after the start");
  assert.equal(packageBlocker(p, isoAddDays(NOW.date, SITE.onlineWindowDays), NOW), null);
  assert.equal(packageBlocker(p, isoAddDays(NOW.date, SITE.onlineWindowDays + 1), NOW), "TOO_FAR");
  assert.equal(packageBlocker(p, isoAddDays(NOW.date, SITE.onlineWindowDays + 1), NOW, true), null, "staff window is longer");
  assert.equal(packageBlocker(pkg({ active: false }), DAY, NOW), "TIER_INACTIVE");
  assert.equal(packageBlocker(pkg({ tierIds: ["pc", "ghost"] }), DAY, NOW), "TIER_INACTIVE");
  for (const m of Object.values(BLOCKER_MESSAGES)) assert.ok(m.length > 0);
});

test("a daypass occupies one device of EACH of its tiers; hourly bookings of other tiers are unaffected", () => {
  const dp = res({ kind: "daypass", tier: "pc", daypassTiers: ["pc", "ps5"] });
  assert.deepEqual(occupiedTiers(dp), ["pc", "ps5"]);
  assert.equal(occupiesTier(dp, "ps5"), true);
  assert.equal(occupiesTier(dp, "pro"), false);
  assert.deepEqual(occupiedTiers(res()), ["pc"], "hourly: just its tier");
  assert.deepEqual(occupiedTiers(res({ daypassTiers: ["pc", "ps5"] })), ["pc"], "daypassTiers is ignored on hourly records");

  const occ = dailyOccupancy([dp], DAY, "ps5", SITE.openHour, SITE.closeHour);
  const at = (hour: number) => occ.find((o) => o.hour === hour)?.occupied ?? 0;
  assert.equal(at(OPEN + 2), 1);
  assert.equal(at(OPEN + 6), 1);
  assert.equal(at(OPEN + 7), 0, "the end hour is free again");
  assert.equal(at(OPEN + 1), 0);
});

test("packageFits: every tier needs a free device for the WHOLE window", () => {
  const p = pkg();
  const cap = (t: string) => (t === "ps5" ? 2 : 10);
  const dp = (tier: string) => res({ kind: "daypass", tier, daypassTiers: ["pc", "ps5"] });
  assert.equal(packageFits(p, DAY, { pc: [], ps5: [] }, cap), true);
  // one ps5 device taken for one hour in the middle: one more is still free
  assert.equal(packageFits(p, DAY, { pc: [], ps5: [res({ tier: "ps5", startHour: OPEN + 4, hours: 1 })] }, cap), true);
  // both ps5 devices taken in the middle of the window: no fit even though pc is empty
  assert.equal(packageFits(p, DAY, { pc: [], ps5: [res({ tier: "ps5", startHour: OPEN + 4, hours: 1, seatCount: 2 })] }, cap), false);
  // ... but a pc-only package still fits
  assert.equal(packageFits(pkg({ tierIds: ["pc"] }), DAY, { pc: [] }, cap), true);
  // bookings just outside the window do not matter
  assert.equal(packageFits(p, DAY, { pc: [], ps5: [res({ tier: "ps5", startHour: OPEN, hours: 2, seatCount: 2 }), res({ tier: "ps5", startHour: OPEN + 7, hours: 2, seatCount: 2 })] }, cap), true);
  // two daypasses already hold both ps5 devices
  assert.equal(packageFits(p, DAY, { pc: [dp("pc"), dp("pc")], ps5: [dp("pc"), dp("pc")] }, cap), false);
  // another day is independent
  assert.equal(packageFits(p, "2031-06-13", { pc: [], ps5: [dp("pc"), dp("pc")].map((r) => ({ ...r, date: DAY })) }, cap), true, "a different day is independent");
  // canReserve ignores the booking being edited
  const mine = dp("pc");
  assert.equal(packageFits(p, DAY, { pc: [mine], ps5: [mine, dp("pc")] }, cap, mine.id), true);
  assert.equal(packageFits(p, DAY, { pc: [mine], ps5: [mine, dp("pc")] }, cap), false);
  assert.equal(canReserve({ tier: "ps5", date: DAY, startHour: OPEN + 2, seatCount: 1, hours: 5 }, [dp("pc")], 2), true);
});

test("booking input: online needs a phone, staff do not; dates follow the window; the price is never an input", () => {
  const base = { packageId: pkg().id, date: DAY, name: "  علی   رضایی ", phone: "۰۹۱۲۳۴۵۶۷۸۹", note: " " };
  const ok = parseDaypassBooking({ ...base, total: 1, price: 1, pricePerSeat: 1 }, { staff: false, now: NOW });
  assert.ok(ok.ok);
  assert.deepEqual(ok.value, { packageId: pkg().id, date: DAY, name: "علی رضایی", phone: "09123456789", note: "" });

  const bad = (over: Record<string, unknown>, field: string, staff = false) => {
    const r = parseDaypassBooking({ ...base, ...over }, { staff, now: NOW });
    assert.ok(!r.ok && r.field === field, JSON.stringify(over));
  };
  bad({ packageId: "nope" }, "packageId");
  bad({ packageId: undefined }, "packageId");
  bad({ date: "2031-13-40" }, "date");
  bad({ date: "2031-06-09" }, "date");
  bad({ date: isoAddDays(NOW.date, SITE.onlineWindowDays + 1) }, "date");
  bad({ name: "ع" }, "name");
  bad({ name: "x".repeat(61) }, "name");
  bad({ phone: "" }, "phone");
  bad({ phone: "0212345678" }, "phone");
  bad({ note: "x".repeat(201) }, "note");
  const staff = parseDaypassBooking({ ...base, phone: "" }, { staff: true, now: NOW });
  assert.ok(staff.ok && staff.value.phone === "");
  assert.ok(parseDaypassBooking({ ...base, date: isoAddDays(NOW.date, 100) }, { staff: true, now: NOW }).ok);
  bad({ phone: "123" }, "phone", true);

  const edit = parseDaypassEdit({ date: "2031-06-01", name: "نام", phone: "", note: "" }, NOW);
  assert.ok(edit.ok, "an edit may move a booking to a past date (corrections), the package is not part of it");
  void NO_PACKAGE;
});

test("draft: ONE fixed price whatever the hours or devices; one slot per tier; online holds like any pending booking", () => {
  const p = pkg({ price: 550000, startHour: 14, endHour: 19 });
  const input = { packageId: p.id, date: DAY, name: "علی", phone: "09123456789", note: "" };
  const d = daypassDraft(p, input, { source: "online", status: "pending", nowMs: Date.parse("2031-06-10T08:00:00Z"), paymentStatus: "none" });
  assert.equal(d.kind, "daypass");
  assert.equal(d.total, 550000);
  assert.equal(d.pricePerSeat, 550000, "for a daypass 'per seat' holds the package price");
  assert.equal(d.seatCount, 1);
  assert.equal(d.hours, 5);
  assert.equal(d.startHour, 14);
  assert.equal(d.tier, "pc");
  assert.deepEqual(d.daypassTiers, ["pc", "ps5"]);
  assert.equal(d.packageId, p.id);
  assert.equal(d.packageName, p.name);
  assert.equal(d.status, "pending");
  assert.ok(d.paymentExpiresAt && d.paymentExpiresAt > "2031-06-10T08:00:00Z");

  const staff = daypassDraft(p, { ...input, phone: "" }, { source: "phone", status: "confirmed", createdBy: "boss", paymentStatus: "paid" });
  assert.equal(staff.paymentExpiresAt, null, "phone bookings have no deadline");
  assert.equal(staff.createdBy, "boss");
  assert.equal(staff.paymentStatus, "paid");
  assert.equal(tierNames(["pc", "ps5"]), "سیستم گیمینگ + پلی‌استیشن ۵");
});

test("statuses: awaiting_payment holds capacity, leads to confirmed/cancelled/expired, and is counted in the stats", () => {
  assert.equal(canTransition("pending", "awaiting_payment"), true);
  assert.equal(canTransition("awaiting_payment", "confirmed"), true);
  assert.equal(canTransition("awaiting_payment", "cancelled"), true);
  assert.equal(canTransition("awaiting_payment", "expired"), true);
  assert.equal(canTransition("awaiting_payment", "completed"), false);
  assert.equal(canTransition("confirmed", "awaiting_payment"), false);
  const w = res({ status: "awaiting_payment", kind: "daypass", daypassTiers: ["pc", "ps5"], total: 550000 });
  assert.equal(canReserve({ tier: "ps5", date: DAY, startHour: OPEN + 2, seatCount: 2, hours: 1 }, [w], 2), false, "an unpaid daypass holds the devices");
  const stats = computeStats([w, res({ status: "pending" }), res({ status: "confirmed", total: 100 })], DAY, "2031-06-12T10:00:00Z");
  assert.equal(stats.awaitingPayment, 1);
  assert.equal(stats.pending, 1);
});

// ------------------------------------------------------------------------------------------------ payment adapters

const payment = (over: Partial<Payment> = {}): Payment => ({
  id: "11111111-2222-4333-8444-555555555555", reservationId: "r", provider: "fake", amount: 550000, status: "pending", authority: "AUTH1",
  refId: "", createdAt: "", paidAt: null, ...over,
});

test("payment settings come from the environment", () => {
  const keep = { ...process.env };
  try {
    delete process.env.PAYMENT_PROVIDER;
    delete process.env.PAYMENT_HOLD_MINUTES;
    assert.equal(paymentProvider(), "manual", "the safe default");
    assert.equal(holdMinutes(), 180, "a manual payment needs time");
    process.env.PAYMENT_PROVIDER = "ZarinPal";
    assert.equal(paymentProvider(), "zarinpal");
    assert.equal(holdMinutes(), 15);
    process.env.PAYMENT_HOLD_MINUTES = "30";
    assert.equal(holdMinutes(), 30);
    process.env.PAYMENT_HOLD_MINUTES = "0";
    assert.equal(holdMinutes(), 15);
    process.env.PAYMENT_PROVIDER = "paypal";
    assert.equal(paymentProvider(), "manual", "an unknown provider never enables anything");
    process.env.SITE_URL = "https://cafe.example.com/";
    assert.equal(siteBaseUrl(new Request("http://localhost:3000/x")), "https://cafe.example.com");
    delete process.env.SITE_URL;
    assert.equal(siteBaseUrl(new Request("http://localhost:3000/x")), "http://localhost:3000");
  } finally {
    process.env = keep;
  }
});

test("the fake gateway is refused in production unless explicitly allowed", () => {
  const keep = { ...process.env };
  try {
    (process.env as Record<string, string>).NODE_ENV = "production";
    delete process.env.PAYMENT_ALLOW_FAKE;
    assert.equal(fakeAllowed(), false);
    assert.equal(gatewayFor("fake"), null);
    process.env.PAYMENT_ALLOW_FAKE = "true";
    assert.equal(gatewayFor("fake")?.id, "fake");
    (process.env as Record<string, string>).NODE_ENV = "development";
    delete process.env.PAYMENT_ALLOW_FAKE;
    assert.equal(gatewayFor("fake")?.id, "fake");
    delete process.env.ZARINPAL_MERCHANT_ID;
    assert.equal(gatewayFor("zarinpal"), null, "no merchant id, no gateway");
    process.env.ZARINPAL_MERCHANT_ID = "abc";
    assert.equal(gatewayFor("zarinpal")?.id, "zarinpal");
    process.env.PAYMENT_PROVIDER = "manual";
    assert.equal(activeGateway()?.id, "manual");
  } finally {
    process.env = keep;
  }
});

test("fake and manual gateways", async () => {
  const s = await fakeGateway.start({ paymentId: "p1", amount: 1, description: "", mobile: "", callbackUrl: "" });
  assert.deepEqual(s, { ok: true, authority: "fake-p1", redirectUrl: "/pay/fake/p1" });
  assert.deepEqual(await fakeGateway.verify({ payment: payment(), query: { status: "ok" } }), { ok: true, refId: "FAKE-11111111" });
  assert.deepEqual(await fakeGateway.verify({ payment: payment(), query: { status: "failed" } }), { ok: false, reason: "CANCELLED" });
  assert.deepEqual(await fakeGateway.verify({ payment: payment(), query: {} }), { ok: false, reason: "CANCELLED" });

  const m = await manualGateway.start({ paymentId: "p1", amount: 1, description: "", mobile: "", callbackUrl: "" });
  assert.ok(m.ok && m.manual && m.manual.instructions.length > 0 && m.authority === "");
  const v = await manualGateway.verify({ payment: payment({ provider: "manual" }), query: { status: "ok" } });
  assert.equal(v.ok, false, "a manual payment can never be settled by a browser callback");
});

test("zarinpal adapter: request shape (rials), verification rules, never trusting the browser", async () => {
  const keep = { ...process.env };
  const realFetch = globalThis.fetch;
  const calls: { url: string; body: any }[] = [];
  let reply: unknown = {};
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(reply), { status: 200 });
  }) as typeof fetch;
  try {
    process.env.ZARINPAL_MERCHANT_ID = "merchant-1";
    delete process.env.ZARINPAL_BASE_URL;
    reply = { data: { code: 100, authority: "A0000123" }, errors: [] };
    const s = await zarinpalGateway.start({ paymentId: "p1", amount: 550000, description: "پکیج", mobile: "09123456789", callbackUrl: "https://x.example/api/payments/callback?pid=p1" });
    assert.deepEqual(s, { ok: true, authority: "A0000123", redirectUrl: "https://payment.zarinpal.com/pg/StartPay/A0000123" });
    assert.equal(calls[0].url, "https://payment.zarinpal.com/pg/v4/payment/request.json");
    assert.equal(calls[0].body.merchant_id, "merchant-1");
    assert.equal(calls[0].body.amount, 5_500_000, "toman x 10 = rials");
    assert.equal(calls[0].body.callback_url, "https://x.example/api/payments/callback?pid=p1");

    reply = { data: [], errors: { code: -9, message: "invalid" } };
    const refused = await zarinpalGateway.start({ paymentId: "p1", amount: 1, description: "", mobile: "", callbackUrl: "" });
    assert.equal(refused.ok, false);

    // verify: the browser's "Status" and "Authority" are only hints, the gateway decides
    const p = payment({ provider: "zarinpal", authority: "A0000123" });
    calls.length = 0;
    assert.deepEqual(await zarinpalGateway.verify({ payment: p, query: { Status: "NOK", Authority: "A0000123" } }), { ok: false, reason: "CANCELLED" });
    assert.equal(calls.length, 0, "a cancelled payment is not even sent to the gateway");
    assert.equal((await zarinpalGateway.verify({ payment: p, query: { Status: "OK", Authority: "OTHER" } })).ok, false, "authority must match ours");
    assert.equal(calls.length, 0);
    reply = { data: { code: 100, ref_id: 12345 }, errors: [] };
    assert.deepEqual(await zarinpalGateway.verify({ payment: p, query: { Status: "OK", Authority: "A0000123" } }), { ok: true, refId: "12345" });
    assert.equal(calls[0].url, "https://payment.zarinpal.com/pg/v4/payment/verify.json");
    assert.equal(calls[0].body.amount, 5_500_000);
    assert.equal(calls[0].body.authority, "A0000123");
    reply = { data: { code: 101, ref_id: 12345 }, errors: [] };
    assert.equal((await zarinpalGateway.verify({ payment: p, query: { Status: "OK", Authority: "A0000123" } })).ok, true, "101 = already verified");
    reply = { data: [], errors: { code: -50 } };
    assert.equal((await zarinpalGateway.verify({ payment: p, query: { Status: "OK", Authority: "A0000123" } })).ok, false);
    globalThis.fetch = (async () => { throw new Error("network down"); }) as typeof fetch;
    const down = await zarinpalGateway.verify({ payment: p, query: { Status: "OK", Authority: "A0000123" } });
    assert.ok(!down.ok && down.reason === "FAILED", "an unreachable gateway is a failure, never a payment");
    delete process.env.ZARINPAL_MERCHANT_ID;
    assert.equal((await zarinpalGateway.start({ paymentId: "p", amount: 1, description: "", mobile: "", callbackUrl: "" })).ok, false);
  } finally {
    globalThis.fetch = realFetch;
    process.env = keep;
  }
});
