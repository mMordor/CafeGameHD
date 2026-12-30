import { json } from "./http";

// The standard "too many requests" answer (429 with Retry-After).
export function rateLimitedBody(retryAfterSec: number): Response {
  return json({ error: "تعداد درخواست‌ها زیاد است. چند دقیقه بعد دوباره تلاش کنید.", code: "RATE_LIMITED" }, 429, {
    "Retry-After": String(retryAfterSec),
  });
}
