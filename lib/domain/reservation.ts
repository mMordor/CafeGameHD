import type { Source, Status, TierId } from "../config";
import type { NowInfo } from "../time";
import { intervalsOverlap } from "./availability";

export type Reservation = {
  id: string; // internal identifier (UUID)
  serial: string; // customer-facing 4-digit code ("0000".."9999")
  tier: TierId;
  seatCount: number; // how many seats/consoles; individual seat numbers are NOT stored
  date: string; // Gregorian ISO (YYYY-MM-DD)
  startHour: number;
  hours: number;
  name: string;
  phone: string;
  note: string;
  status: Status;
  source: Source;
  createdBy?: string;
  pricePerSeat: number;
  total: number; // historical total (toman)
  // Deadline of the current waiting phase of an ONLINE booking (legacy column name): SMS verification while
  // "pending", payment while "awaiting_payment". null for phone bookings.
  paymentExpiresAt: string | null;
  // Daypass bookings: a fixed-price package that occupies one device of EACH of its tiers for its whole window.
  // `tier` is the first of them; `daypassTiers` lists all (empty for hourly bookings).
  kind?: ReservationKind; // undefined = "hourly" (older records)
  packageId?: string | null;
  packageName?: string; // name of the package when it was booked
  daypassTiers?: TierId[];
  paymentStatus?: PaymentStatus; // "none" for hourly bookings
  createdAt: string;
  updatedAt?: string;
};

export type ReservationKind = "hourly" | "daypass";
// none = no payment involved (hourly); pending = waiting for the customer to pay; paid; refunded;
// refund_needed = the customer paid but the booking could not be kept (capacity was taken meanwhile).
export type PaymentStatus = "none" | "pending" | "paid" | "refunded" | "refund_needed";

export type NewReservation = Omit<Reservation, "id" | "serial" | "createdAt" | "updatedAt">;

export const isDaypass = (r: { kind?: ReservationKind }): boolean => r.kind === "daypass";

// Tiers whose devices this booking occupies.
export const occupiedTiers = (r: { tier: TierId; kind?: ReservationKind; daypassTiers?: TierId[] }): TierId[] =>
  r.kind === "daypass" && r.daypassTiers && r.daypassTiers.length > 0 ? r.daypassTiers : [r.tier];

export const occupiesTier = (r: { tier: TierId; kind?: ReservationKind; daypassTiers?: TierId[] }, tier: TierId): boolean =>
  occupiedTiers(r).includes(tier);

// Statuses that hold capacity and a serial. "pending" holds them only until the sweep expires it
// (payment_expires_at = verification deadline); cancelled / no_show / completed / expired release everything.
export const BLOCKING_STATUSES: readonly Status[] = ["pending", "awaiting_payment", "confirmed", "checked_in"];
export const isBlocking = (r: { status: Status }): boolean => BLOCKING_STATUSES.includes(r.status);

export const hasEnded = (r: { date: string; startHour: number; hours: number }, now: NowInfo): boolean =>
  r.date < now.date || (r.date === now.date && r.startHour + r.hours <= now.hour);

// A serial is "in use" while its reservation still holds seats and has not ended.
export const serialInUse = (r: Reservation, now: NowInfo): boolean => isBlocking(r) && !hasEnded(r, now);

export function activeSerials(list: Reservation[], now: NowInfo): Set<string> {
  const used = new Set<string>();
  for (const r of list) if (serialInUse(r, now)) used.add(r.serial);
  return used;
}

type Candidate = {
  tier: TierId;
  date: string;
  startHour: number;
  seatCount: number;
  hours: number;
};

export type HourlyOccupancy = {
  hour: number;
  occupied: number;
};

// Occupied capacity for each requested hour.
export function getHourlyOccupancy(list: Reservation[], c: Candidate, ignoreId?: string): HourlyOccupancy[] {
  const requestedHours = Array.from({ length: c.hours }, (_, index) => c.startHour + index);

  return requestedHours.map((hour) => {
    const occupied = list
      .filter(
        (r) =>
          r.id !== ignoreId &&
          r.date === c.date &&
          occupiesTier(r, c.tier) &&
          isBlocking(r) &&
          intervalsOverlap(hour, 1, r.startHour, r.hours)
      )
      .reduce((total, r) => total + r.seatCount, 0);
    return { hour, occupied };
  });
}

// Occupied capacity for every bookable hour of a day (for the public availability API).
export function dailyOccupancy(
  list: Reservation[],
  date: string,
  tier: TierId,
  openHour: number,
  closeHour: number
): HourlyOccupancy[] {
  return getHourlyOccupancy(list, { tier, date, startHour: openHour, seatCount: 0, hours: closeHour - openHour });
}

export function hasEnoughCapacity(occupancy: HourlyOccupancy[], capacity: number, requestedCount: number): boolean {
  return occupancy.every((item) => item.occupied + requestedCount <= capacity);
}

// Checks the booking against the day's capacity: hourly occupancy, then every hour must fit.
export function canReserve(c: Candidate, list: Reservation[], capacity: number, ignoreId?: string): boolean {
  const occupancy = getHourlyOccupancy(list, c, ignoreId);
  return hasEnoughCapacity(occupancy, capacity, c.seatCount);
}
