// Entry points for the storage layer. This build is PostgreSQL-only (db/schema.sql).
// Singletons live on globalThis so Next.js dev hot-reload does not open new pools/stores.
import { createPostgresStore } from "./postgres";
import { createPostgresOtpStore } from "./otp";
import { createPostgresContentStore } from "./content";
import { createPostgresEventRegistrationStore } from "./eventRegistrations";
import { createPostgresMediaStore } from "./media";
import { createPostgresTierStore } from "./tiers";
import { createPostgresDaypassStore } from "./daypass";
import { createPostgresPaymentStore } from "./payments";
import { getPool } from "./pool";
import type { ReservationStore, OtpStore, ContentStore, EventRegistrationStore, MediaStore, TierStore, DaypassStore, PaymentStore } from "./types";

const g = globalThis as unknown as {
  __gzStore?: ReservationStore;
  __gzOtp?: OtpStore;
  __gzContent?: ContentStore;
  __gzEventReg?: EventRegistrationStore;
  __gzMedia?: MediaStore;
  __gzTiers?: TierStore;
  __gzDaypass?: DaypassStore;
  __gzPayments?: PaymentStore;
};

export function getStore(): ReservationStore {
  if (g.__gzStore) return g.__gzStore;
  getPool(); // fails fast with a clear error when DATABASE_URL is missing
  g.__gzStore = createPostgresStore();
  return g.__gzStore;
}

export function getOtpStore(): OtpStore {
  if (g.__gzOtp) return g.__gzOtp;
  getPool();
  g.__gzOtp = createPostgresOtpStore();
  return g.__gzOtp;
}

export function getContentStore(): ContentStore {
  if (g.__gzContent) return g.__gzContent;
  getPool();
  g.__gzContent = createPostgresContentStore();
  return g.__gzContent;
}

export function getEventRegistrationStore(): EventRegistrationStore {
  if (g.__gzEventReg) return g.__gzEventReg;
  getPool();
  g.__gzEventReg = createPostgresEventRegistrationStore();
  return g.__gzEventReg;
}

export function getMediaStore(): MediaStore {
  if (g.__gzMedia) return g.__gzMedia;
  getPool();
  g.__gzMedia = createPostgresMediaStore();
  return g.__gzMedia;
}

export function getTierStore(): TierStore {
  if (g.__gzTiers) return g.__gzTiers;
  getPool();
  g.__gzTiers = createPostgresTierStore();
  return g.__gzTiers;
}

export function getDaypassStore(): DaypassStore {
  if (g.__gzDaypass) return g.__gzDaypass;
  getPool();
  g.__gzDaypass = createPostgresDaypassStore();
  return g.__gzDaypass;
}

export function getPaymentStore(): PaymentStore {
  if (g.__gzPayments) return g.__gzPayments;
  getPool();
  g.__gzPayments = createPostgresPaymentStore();
  return g.__gzPayments;
}

// Test helper: drops cached singletons so the next call reconnects (e.g. to a fresh test database).
export function resetStores() {
  g.__gzStore = undefined;
  g.__gzOtp = undefined;
  g.__gzContent = undefined;
  g.__gzEventReg = undefined;
  g.__gzMedia = undefined;
  g.__gzTiers = undefined;
  g.__gzDaypass = undefined;
  g.__gzPayments = undefined;
}
