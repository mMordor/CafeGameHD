// Unit tests: phone normalization and OTP hashing.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizePhone } from "../lib/phone";
import { generateCode, hashCode, codeMatches } from "../lib/domain/otp";
import { OTP } from "../lib/config";

process.env.AUTH_SECRET = "unit-test-secret-0123456789abcdef";

test("normalizePhone: Iranian mobile shapes collapse to 09xxxxxxxxx", () => {
  assert.equal(normalizePhone("09121234567"), "09121234567");
  assert.equal(normalizePhone("+989121234567"), "09121234567");
  assert.equal(normalizePhone("00989121234567"), "09121234567");
  assert.equal(normalizePhone("989121234567"), "09121234567");
  assert.equal(normalizePhone("9121234567"), "09121234567");
  assert.equal(normalizePhone("۰۹۱۲۱۲۳۴۵۶۷"), "09121234567"); // Persian digits
  assert.equal(normalizePhone("0912 123 4567"), "09121234567"); // spaces/dashes
  assert.equal(normalizePhone("0912-123-4567"), "09121234567");
});

test("normalizePhone rejects non-mobiles and junk", () => {
  assert.equal(normalizePhone(""), null);
  assert.equal(normalizePhone(undefined), null);
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone("0912123456"), null); // too short
  assert.equal(normalizePhone("091212345678"), null); // too long
  assert.equal(normalizePhone("abc"), null);
  assert.equal(normalizePhone("09121234abc"), null);
});

test("generateCode produces the configured number of digits", () => {
  for (let i = 0; i < 50; i++) assert.match(generateCode(), new RegExp(`^\\d{${OTP.codeLength}}$`));
});

test("hashCode is deterministic per phone+code, differs across phones, and codeMatches verifies", () => {
  const a = hashCode("09121234567", "123456");
  assert.equal(a, hashCode("09121234567", "123456"));
  assert.notEqual(a, hashCode("09129999999", "123456")); // bound to the phone
  assert.notEqual(a, hashCode("09121234567", "654321"));
  assert.match(a, /^[A-Za-z0-9_-]+$/); // base64url — safe to store
  assert.equal(codeMatches("09121234567", "123456", a), true);
  assert.equal(codeMatches("09121234567", "654321", a), false);
  assert.equal(codeMatches("09129999999", "123456", a), false);
});
