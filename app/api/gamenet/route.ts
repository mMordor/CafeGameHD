import { getGamenetContent } from "@/lib/gamenet/content";
import { json, storageFailure } from "@/lib/http";

export const dynamic = "force-dynamic";

// Public: everything the /gamenet page shows (only active items; finished events are hidden).
export async function GET() {
  try {
    const content = await getGamenetContent();
    // Short shared cache: the admin's changes appear within ~30 s even without revalidation.
    return json(content, 200, { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=60" });
  } catch (e) {
    return storageFailure(e, "محتوا");
  }
}
