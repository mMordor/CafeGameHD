
import type { Status } from "../config";

// Allowed reservation status transitions.
export const TRANSITIONS: Record<Status, Status[]> = {
  // pending -> awaiting_payment happens when a daypass booking's phone is verified.
  pending: ["confirmed", "awaiting_payment", "cancelled", "expired"],

  awaiting_payment: ["confirmed", "cancelled", "expired"],

  confirmed: ["checked_in", "no_show", "cancelled"],

  checked_in: ["completed", "cancelled", "confirmed"],

  completed: ["checked_in"],

  no_show: ["confirmed", "checked_in"],

  cancelled: ["confirmed"],

  expired: [],
};

export const canTransition = (
  from: Status,
  to: Status
): boolean => TRANSITIONS[from]?.includes(to) ?? false;

export const nextStatuses = (from: Status): Status[] =>
  TRANSITIONS[from] ?? [];
