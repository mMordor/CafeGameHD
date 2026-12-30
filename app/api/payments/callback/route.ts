import { settleReturn } from "@/lib/payments/service";
import { refreshTiers } from "@/lib/tiersGuard";
import { isUuid } from "@/lib/storage/content";

export const dynamic = "force-dynamic";

// The customer's browser comes back here from the payment gateway (?pid=<our payment id>&<gateway parameters>).
// We never trust the browser: the gateway adapter verifies the payment with the gateway itself, the payment is
// settled at most once, and the booking is confirmed. Then the customer is sent to the result page.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const pid = url.searchParams.get("pid") ?? "";
  const result = (id: string) => Response.redirect(new URL(`/reserve/payment/${id}`, url.origin), 303);
  if (!isUuid(pid)) return Response.redirect(new URL("/reserve", url.origin), 303);

  const query: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    if (k !== "pid") query[k] = v;
  });
  try {
    await refreshTiers().catch(() => undefined);
    await settleReturn(pid, query);
  } catch (e) {
    console.error(`[payment] callback failed for ${pid}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return result(pid); // the page shows the real state read from the database
}
