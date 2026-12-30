import type { NewReservation, Reservation } from "../domain/reservation";
import type { DaypassPackage, PackageInput } from "../daypass";
import type { MediaKind } from "../media";
import type { Payment, PaymentSource } from "../payments/types";
import type { TierInput, TierRow } from "../tiers";
import type { RegistrationBlocker, RegistrationStatus } from "../gamenet/registration";
import type { ResourceName } from "../gamenet/resources";

export class StorageError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "StorageError";
    this.code = code;
  }
}

export type CreateOptions = { maxActivePerPhone?: number };

export type CreateResult =
  | {
      ok: true;
      reservation: Reservation;
    }
  | {
      ok: false;
      code: "CONFLICT";
    }
  | {
      ok: false;
      code: "DUPLICATE";
      // The existing blocking reservation that made this a duplicate. The online flow uses it to
      // send the customer back to their still-pending reservation (new SMS code, same booking).
      reservation?: Reservation;
    }
  | {
      ok: false;
      code: "PHONE_LIMIT" | "SERIAL_EXHAUSTED";
    };

// Called with the CURRENT stored record inside the store's lock, so read-modify-write is atomic.
export type UpdateDecision =
  | { patch: Partial<Reservation> }
  | { error: { code: string; message: string } };

export type UpdateResult =
  | { ok: true; reservation: Reservation }
  | { ok: false; code: string; message?: string };

export type ListFilter = { date?: string; tier?: string; status?: string };

export type ReservationStore = {
  kind: string;
  list(filter?: ListFilter): Promise<Reservation[]>;
  // Reservations that currently hold seats for a date + tier (public availability).
  listBlocking(date: string, tier: string): Promise<Reservation[]>;
  // The online reservation currently holding this serial for this exact phone (null when none).
  findActiveBySerial(serial: string, phone: string): Promise<Reservation | null>;
  getById(id: string): Promise<Reservation | null>;
  create(draft: NewReservation, options?: CreateOptions): Promise<CreateResult>;
  update(id: string, decide: (current: Reservation) => UpdateDecision): Promise<UpdateResult>;
  remove(id: string): Promise<boolean>;
};

// ---------------------------------------------------------------------------
// OTP verifications. The raw code is NEVER stored — only its hash.
// ---------------------------------------------------------------------------
export type OtpRecord = {
  id: string;
  phone: string;
  codeHash: string;
  attempts: number;
  expiresAt: string;
  verifiedAt: string | null;
  consumedAt: string | null;
  createdAt: string;
};

export type OtpStore = {
  // Creates a new attempt and consumes (invalidates) all previous unconsumed ones for that phone.
  create(input: { phone: string; codeHash: string; expiresAt: string }): Promise<OtpRecord>;
  // The newest unconsumed, unverified attempt for a phone (or null).
  latestActive(phone: string): Promise<OtpRecord | null>;
  // Counts one wrong try; returns the new attempt count.
  bumpAttempts(id: string): Promise<number>;
  // Marks the attempt verified and consumed.
  consume(id: string): Promise<void>;
};

// ---------------------------------------------------------------------------
// Gamenet page content (slides, news, games, events, videos). One generic store: the shape of each
// block is described by lib/gamenet/resources.ts.
// ---------------------------------------------------------------------------
export type ContentRecord = {
  id: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string | null;
  sortOrder?: number; // only for blocks with a manual order
  [key: string]: unknown;
};

export type ContentStore = {
  // activeOnly = what the public page shows (is_active, plus the block's public filter and limit).
  list(resource: ResourceName, opts?: { activeOnly?: boolean }): Promise<ContentRecord[]>;
  get(resource: ResourceName, id: string): Promise<ContentRecord | null>;
  // `columns` are snake_case column -> value pairs produced by parseResource (never raw input).
  create(resource: ResourceName, columns: Record<string, unknown>): Promise<ContentRecord>;
  update(resource: ResourceName, id: string, columns: Record<string, unknown>): Promise<ContentRecord | null>;
  remove(resource: ResourceName, id: string): Promise<boolean>;
  // `ids` must be exactly the ids currently in the table, in the new order; false when they differ.
  reorder(resource: ResourceName, ids: string[]): Promise<boolean>;
  // Raises the counter of an active video; returns the new total (null when there is no such video).
  incrementVideoViews(id: string): Promise<number | null>;
};

// ---------------------------------------------------------------------------
// Event (tournament) registrations made on the /gamenet page (see lib/gamenet/registration.ts).
// ---------------------------------------------------------------------------
export type EventRegistration = {
  id: string;
  eventId: string;
  name: string;
  phone: string; // canonical 09xxxxxxxxx; never sent to the public
  teamName: string;
  status: RegistrationStatus; // a pending one past its deadline is reported as "expired"
  expiresAt: string;
  confirmedAt: string | null;
  createdAt: string;
};

export type RegistrationCreateResult =
  | { ok: true; registration: EventRegistration; renewed: boolean } // renewed = this phone already had a pending one: its hold was extended
  | { ok: false; code: RegistrationBlocker | "NOT_FOUND" | "ALREADY_REGISTERED" };

export type EventRegistrationStore = {
  // Atomic per event (the event row is locked): checks the rules, the capacity and duplicates.
  create(input: { eventId: string; name: string; phone: string; teamName: string; holdMinutes: number }): Promise<RegistrationCreateResult>;
  // The pending, not yet expired registration of this phone (null otherwise).
  findPending(eventId: string, id: string, phone: string): Promise<EventRegistration | null>;
  confirm(eventId: string, id: string, phone: string): Promise<EventRegistration | null>;
  expire(id: string): Promise<void>;
  // Admin: releases the place of a pending or confirmed registration (null when there is none).
  cancel(eventId: string, id: string): Promise<EventRegistration | null>;
  listForEvent(eventId: string): Promise<EventRegistration[]>;
};

// ---------------------------------------------------------------------------
// Uploaded images / video clips (see lib/media.ts).
// ---------------------------------------------------------------------------
export type MediaMeta = { id: string; filename: string; kind: MediaKind | null; mime: string | null; size: number; complete: boolean };

export type MediaStore = {
  init(filename: string, size: number): Promise<string>;
  getMeta(id: string): Promise<MediaMeta | null>;
  setKind(id: string, kind: MediaKind, mime: string): Promise<void>;
  putChunk(id: string, index: number, data: Buffer): Promise<boolean>;
  complete(id: string): Promise<{ ok: true; meta: MediaMeta } | { ok: false; reason: "NOT_FOUND" | "INCOMPLETE" }>;
  readChunk(id: string, index: number): Promise<Buffer | null>;
  remove(id: string): Promise<boolean>;
  prune(refs: { table: string; column: string }[]): Promise<{ removed: number; bytes: number }>;
  usage(): Promise<{ files: number; bytes: number }>;
};

// ---------------------------------------------------------------------------
// Tiers (kinds of bookable devices) managed in the dashboard (table system_tiers, see lib/tiers.ts).
// ---------------------------------------------------------------------------
export type TierStore = {
  list(): Promise<TierRow[]>; // every tier, inactive ones included, in display order
  get(id: string): Promise<TierRow | null>;
  inUseIds(): Promise<Set<string>>; // tiers that have at least one reservation
  create(id: string, input: TierInput): Promise<TierRow>;
  update(id: string, patch: Partial<TierInput>): Promise<TierRow | null>;
  // Only tiers without any reservation can be deleted (otherwise deactivate them).
  remove(id: string): Promise<{ ok: true } | { ok: false; reason: "NOT_FOUND" | "IN_USE" }>;
};

// ---------------------------------------------------------------------------
// Daypass packages (table daypass_packages, see lib/daypass.ts) and their payments (table payments).
// ---------------------------------------------------------------------------
export type DaypassStore = {
  list(opts?: { activeOnly?: boolean }): Promise<DaypassPackage[]>; // display order
  get(id: string): Promise<DaypassPackage | null>;
  create(input: PackageInput): Promise<DaypassPackage>;
  update(id: string, patch: Partial<PackageInput>): Promise<DaypassPackage | null>;
  remove(id: string): Promise<boolean>; // bookings keep the package name they were made with
};

export type PaymentStore = {
  create(input: { reservationId: string; provider: PaymentSource; amount: number }): Promise<Payment>;
  get(id: string): Promise<Payment | null>;
  setAuthority(id: string, authority: string): Promise<void>;
  // Atomic: pending -> paid. Returns null when the payment was not pending (already settled): the caller must
  // then do NOTHING, so a repeated callback can never fulfil a booking twice.
  markPaid(id: string, refId: string): Promise<Payment | null>;
  markFailed(id: string): Promise<Payment | null>; // pending -> failed
  markRefunded(id: string): Promise<Payment | null>; // paid -> refunded (the money was returned outside the app)
  latestForReservation(reservationId: string): Promise<Payment | null>;
  listForReservation(reservationId: string): Promise<Payment[]>;
};
