// Pure helpers that shape database records into what the PUBLIC page receives (no database access).
import type { ContentRecord } from "../storage/types";
import { effectiveEventStatus, registrationBlocker } from "./registration";
import type { EventStatus, RegistrationMode } from "./resources";
import type { PublicEvent } from "./types";

// Copies only the listed keys (so internal columns never reach the public page).
export function pick<T>(rec: ContentRecord, keys: string[]): T {
  const out: Record<string, unknown> = { id: rec.id };
  for (const k of keys) out[k] = rec[k];
  return out as T;
}

// What the page shows for an event. Places taken include registrations made on the site, and the
// status is corrected by reality (full, already started), so it never depends on the admin
// remembering to update it.
export function publicEvent(r: ContentRecord, now: Date = new Date()): PublicEvent {
  const total = r.capacityTotal === null || r.capacityTotal === undefined ? null : Number(r.capacityTotal);
  const taken = Number(r.spotsTaken ?? r.capacityFilled ?? 0);
  const stored = String(r.status) as EventStatus;
  const facts = { isActive: true, registration: String(r.registration), status: stored, startAt: String(r.startAt), capacityTotal: total, spotsTaken: taken };
  return {
    ...pick<PublicEvent>(r, ["gameName", "title", "description", "prizePool", "capacityTotal", "startAt", "accent", "buttonText", "buttonLink"]),
    status: effectiveEventStatus(facts, now),
    capacityFilled: taken,
    registration: String(r.registration) as RegistrationMode,
    canRegister: registrationBlocker(facts, now) === null,
  };
}

