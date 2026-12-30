import { json, jsonError, storageFailure } from "@/lib/http";
import { hit } from "@/lib/rateLimit";
import { clientIp, sameOrigin } from "@/lib/requestInfo";
import { getContentStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";

export const dynamic = "force-dynamic";

// Public: counts one play of a video. Cheap abuse limits (a counter, not a security boundary):
// one count per visitor IP per video per 10 minutes when the IP is trusted (TRUST_PROXY=true),
// plus a per-video ceiling so a script cannot inflate it without bound.
export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!sameOrigin(req)) return jsonError(403, "FORBIDDEN", "درخواست نامعتبر است.");
  if (!isUuid(params.id)) return jsonError(404, "NOT_FOUND", "ویدیو پیدا نشد.");

  const ip = clientIp(req);
  if (ip && !hit(`video-view:${params.id}:${ip}`, 1, 10 * 60_000).ok) {
    return json({ counted: false }); // already counted for this visitor; not an error
  }
  if (!hit(`video-view-total:${params.id}`, 120, 60_000).ok) {
    return jsonError(429, "RATE_LIMITED", "درخواست‌های زیاد. کمی بعد دوباره تلاش کنید.");
  }

  try {
    const views = await getContentStore().incrementVideoViews(params.id);
    return views === null ? jsonError(404, "NOT_FOUND", "ویدیو پیدا نشد.") : json({ counted: true, views });
  } catch (e) {
    return storageFailure(e, "محتوا");
  }
}
