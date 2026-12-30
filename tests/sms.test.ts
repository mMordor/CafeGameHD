// Unit tests: the Melipayamak console-API client against a mocked fetch, and management-number parsing.
import test from "node:test";
import assert from "node:assert/strict";
import { createMelipayamak } from "../lib/sms/melipayamak";
import { managementNumbers } from "../lib/sms";

type Call = { url: string; body: any };
const stub = (reply: unknown, status = 200) => {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(reply), { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
};

// ---- Melipayamak -----------------------------------------------------------------------------

test("plain send posts { from, to, text } to /api/send/simple/{key} and accepts a recId", async () => {
  const { calls, fetchImpl } = stub({ recId: 3741437414, status: "" });
  const sms = createMelipayamak({ apiKey: "KEY123", from: "5000123", fetchImpl });
  const r = await sms.send("09121234567", "hello");
  assert.equal(r.ok, true);
  assert.equal(r.providerValue, "3741437414");
  assert.equal(calls[0].url, "https://console.melipayamak.com/api/send/simple/KEY123");
  assert.deepEqual(calls[0].body, { from: "5000123", to: "09121234567", text: "hello" });
});

test("plain send: provider errors, HTTP errors and network failures are reported without leaking the key", async () => {
  const bad = stub({ recId: 0, status: "خط ارسال معتبر نیست" });
  const r1 = await createMelipayamak({ apiKey: "SECRETKEY", from: "x", fetchImpl: bad.fetchImpl }).send("0912", "t");
  assert.equal(r1.ok, false);
  assert.match(r1.error!, /خط ارسال معتبر نیست/);
  assert.ok(!r1.error!.includes("SECRETKEY"));

  const http = stub({ status: "unauthorized" }, 401);
  const r2 = await createMelipayamak({ apiKey: "SECRETKEY", from: "x", fetchImpl: http.fetchImpl }).send("0912", "t");
  assert.equal(r2.ok, false);
  assert.match(r2.error!, /401/);

  const down = createMelipayamak({ apiKey: "SECRETKEY", from: "x", fetchImpl: (async () => { throw new Error("timeout"); }) as typeof fetch });
  const r3 = await down.send("0912", "t");
  assert.equal(r3.ok, false);
  assert.match(r3.error!, /timeout/);
});

test("requestOtp posts { to } to /api/send/otp/{key} and returns the provider's code", async () => {
  const { calls, fetchImpl } = stub({ code: "48213", status: "" });
  const sms = createMelipayamak({ apiKey: "KEY123", from: "5000123", fetchImpl });
  const r = await sms.requestOtp!("09121234567");
  assert.deepEqual(r, { ok: true, code: "48213" });
  assert.equal(calls[0].url, "https://console.melipayamak.com/api/send/otp/KEY123");
  assert.deepEqual(calls[0].body, { to: "09121234567" });
});

test("requestOtp: a missing/invalid code or an HTTP error is a failure; a separate OTP key is honoured", async () => {
  const noCode = stub({ code: "", status: "اعتبار کافی نیست" });
  const r1 = await createMelipayamak({ apiKey: "K", from: "x", fetchImpl: noCode.fetchImpl }).requestOtp!("0912");
  assert.equal(r1.ok, false);
  if (!r1.ok) assert.match(r1.error, /اعتبار کافی نیست/);

  const http = stub({ code: "1234" }, 500);
  assert.equal((await createMelipayamak({ apiKey: "K", from: "x", fetchImpl: http.fetchImpl }).requestOtp!("0912")).ok, false);

  const sep = stub({ code: "5555", status: "" });
  await createMelipayamak({ apiKey: "SIMPLEKEY", otpApiKey: "OTPKEY", from: "x", fetchImpl: sep.fetchImpl }).requestOtp!("0912");
  assert.equal(sep.calls[0].url, "https://console.melipayamak.com/api/send/otp/OTPKEY");
});

test("useOtpService=false: no requestOtp (the app then sends its own code as a plain SMS)", () => {
  const sms = createMelipayamak({ apiKey: "K", from: "x", useOtpService: false });
  assert.equal(sms.requestOtp, undefined);
  assert.equal(typeof sms.send, "function");
});

// ---- management numbers -----------------------------------------------------------------------

test("managementNumbers: several comma-separated numbers are normalized and de-duplicated", () => {
  assert.deepEqual(managementNumbers("09121111111, +989122222222 ،09121111111"), ["09121111111", "09122222222"]);
  assert.deepEqual(managementNumbers("09123334444"), ["09123334444"]);
  assert.deepEqual(managementNumbers(""), []);
  assert.deepEqual(managementNumbers("  "), []);
});
