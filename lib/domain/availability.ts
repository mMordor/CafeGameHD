// Pure time-interval helpers shared by the browser and the server (conflict detection).
// Seat availability is count-based (see HourlyOccupancy in ./reservation): individual
// seat numbers are not stored or tracked anymore.
export const intervalsOverlap = (aStart: number, aHours: number, bStart: number, bHours: number): boolean =>
  aStart < bStart + bHours && bStart < aStart + aHours;
