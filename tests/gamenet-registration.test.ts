// Pure tests (no database): the rules of event registration.
import test from "node:test";
import assert from "node:assert/strict";
import { publicEvent } from "../lib/gamenet/publicEvent";
import { REGISTRATION_ERRORS, effectiveEventStatus, parseRegistrationInput, registrationBlocker } from "../lib/gamenet/registration";
import type { EventFacts } from "../lib/gamenet/registration";

const NOW = new Date("2031-06-01T10:00:00Z");
const facts = (over: Partial<EventFacts> = {}): EventFacts => ({
  isActive: true, registration: "site", status: "open", startAt: "2031-06-05T10:30:00Z", capacityTotal: 16, spotsTaken: 2, ...over,
});

test("input: name, phone (Persian digits too) and optional team are validated and cleaned", () => {
  const ok = parseRegistrationInput({ name: "  علی   رضایی ", phone: "۰۹۱۲۳۴۵۶۷۸۹", teamName: " تیم  آلفا " });
  assert.ok(ok.ok);
  assert.deepEqual(ok.value, { name: "علی رضایی", phone: "09123456789", teamName: "تیم آلفا" });
  assert.equal(parseRegistrationInput({ name: "علی", phone: "+989123456789" }).ok, true);
  const noTeam = parseRegistrationInput({ name: "علی", phone: "09123456789" });
  assert.ok(noTeam.ok && noTeam.value.teamName === "");

  const bad = (body: Record<string, unknown>, field: string) => {
    const r = parseRegistrationInput(body);
    assert.ok(!r.ok && r.field === field, JSON.stringify(body));
  };
  bad({ phone: "09123456789" }, "name");
  bad({ name: "ع", phone: "09123456789" }, "name");
  bad({ name: "x".repeat(81), phone: "09123456789" }, "name");
  bad({ name: 42, phone: "09123456789" }, "name");
  bad({ name: "علی", phone: "0212345678" }, "phone");
  bad({ name: "علی" }, "phone");
  bad({ name: "علی", phone: "09123456789", teamName: "x".repeat(61) }, "teamName");
  bad({ name: "علی", phone: "09123456789", teamName: 5 }, "teamName");
  // control / bidi characters never reach the database
  const sneaky = parseRegistrationInput({ name: "علی\u202E رضایی", phone: "09123456789" });
  assert.ok(sneaky.ok && sneaky.value.name === "علی رضایی");
});

test("blocker: only an active, 'site', open, future event with a free place accepts registrations", () => {
  assert.equal(registrationBlocker(facts(), NOW), null);
  assert.equal(registrationBlocker(facts({ capacityTotal: null, spotsTaken: 500 }), NOW), null, "no limit = never full");
  assert.equal(registrationBlocker(facts({ spotsTaken: 15 }), NOW), null, "last place is still free");
  assert.equal(registrationBlocker(facts({ spotsTaken: 16 }), NOW), "FULL");
  assert.equal(registrationBlocker(facts({ spotsTaken: 40 }), NOW), "FULL");
  assert.equal(registrationBlocker(facts({ status: "full" }), NOW), "FULL");
  assert.equal(registrationBlocker(facts({ status: "almost_full" }), NOW), null);
  assert.equal(registrationBlocker(facts({ status: "closed" }), NOW), "NOT_OPEN");
  assert.equal(registrationBlocker(facts({ status: "finished" }), NOW), "NOT_OPEN");
  assert.equal(registrationBlocker(facts({ isActive: false }), NOW), "NOT_OPEN");
  assert.equal(registrationBlocker(facts({ registration: "link" }), NOW), "NOT_OPEN");
  assert.equal(registrationBlocker(facts({ startAt: "2031-06-01T10:00:00Z" }), NOW), "STARTED");
  assert.equal(registrationBlocker(facts({ startAt: "2031-05-30T10:00:00Z" }), NOW), "STARTED");
  for (const code of ["NOT_FOUND", "NOT_OPEN", "STARTED", "FULL", "ALREADY_REGISTERED"] as const) {
    assert.ok(REGISTRATION_ERRORS[code].message.length > 0 && REGISTRATION_ERRORS[code].status >= 400);
  }
});

test("effective status: the admin's choice corrected by capacity and start time", () => {
  const st = (over: Partial<EventFacts> = {}) => effectiveEventStatus(facts(over), NOW);
  assert.equal(st(), "open");
  assert.equal(st({ spotsTaken: 13 }), "almost_full", "13/16 is over 80%");
  assert.equal(st({ spotsTaken: 12 }), "open");
  assert.equal(st({ status: "almost_full" }), "almost_full");
  assert.equal(st({ spotsTaken: 16 }), "full", "filled places win over a stale 'open'");
  assert.equal(st({ status: "full", spotsTaken: 0 }), "full");
  assert.equal(st({ status: "closed" }), "closed");
  assert.equal(st({ status: "finished" }), "finished");
  assert.equal(st({ startAt: "2031-05-30T10:00:00Z" }), "closed", "started but not marked finished");
  assert.equal(st({ startAt: "2031-05-30T10:00:00Z", status: "finished" }), "finished");
  assert.equal(st({ capacityTotal: null, spotsTaken: 9 }), "open");
});

test("public event: counts site registrations, shows the real status and whether the button registers", () => {
  const record = (over: Record<string, unknown> = {}) => ({
    id: "e1", isActive: true, createdAt: "", updatedAt: null,
    status: "open", gameName: "Valorant", title: "T", description: "D", prizePool: 1000, capacityTotal: 4, capacityFilled: 1,
    registeredCount: 2, spotsTaken: 3, startAt: "2031-06-05T10:30:00Z", accent: "cyan", registration: "site",
    buttonText: "ثبت‌نام", buttonLink: "", ...over,
  });
  const a = publicEvent(record(), NOW);
  assert.equal(a.capacityFilled, 3, "manual + site registrations");
  assert.equal(a.status, "open", "3 of 4 is 75%, still below the 80% 'almost full' line");
  assert.equal(publicEvent(record({ capacityTotal: 5, spotsTaken: 4 }), NOW).status, "almost_full");
  assert.equal(a.canRegister, true);
  assert.equal("registeredCount" in a, false);
  assert.equal("isActive" in a, false);

  const full = publicEvent(record({ spotsTaken: 4 }), NOW);
  assert.equal(full.status, "full");
  assert.equal(full.canRegister, false);

  const link = publicEvent(record({ registration: "link", buttonLink: "https://forms.example.com/x" }), NOW);
  assert.equal(link.registration, "link");
  assert.equal(link.canRegister, false, "link events never open the on-site dialog");
  assert.equal(link.status, "open");
  assert.equal(link.buttonLink, "https://forms.example.com/x");

  const noLimit = publicEvent(record({ capacityTotal: null, spotsTaken: 50 }), NOW);
  assert.equal(noLimit.canRegister, true);
  assert.equal(noLimit.capacityTotal, null);
});
