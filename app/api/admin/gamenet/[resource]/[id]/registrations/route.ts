import { guard } from "@/lib/guard";
import { json, jsonError, storageFailure } from "@/lib/http";
import { getEventRegistrationStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";

export const dynamic = "force-dynamic";

// Admin: who registered for an event (only the "events" block has registrations), newest first.
export async function GET(req: Request, { params }: { params: { resource: string; id: string } }) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  if (params.resource !== "events" || !isUuid(params.id)) return jsonError(404, "NOT_FOUND", "رویداد پیدا نشد.");
  try {
    return json({ registrations: await getEventRegistrationStore().listForEvent(params.id) });
  } catch (e) {
    return storageFailure(e, "ثبت‌نام");
  }
}
