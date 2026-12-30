import { mediaReferences } from "@/lib/gamenet/resources";
import { guard } from "@/lib/guard";
import { json, storageFailure } from "@/lib/http";
import { getMediaStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

// Clean-up: deletes unfinished uploads and uploaded files that no slide, game, video... refers to.
export async function POST(req: Request) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  try {
    const store = getMediaStore();
    const result = await store.prune(mediaReferences());
    return json({ ...result, remaining: await store.usage() });
  } catch (e) {
    return storageFailure(e, "فایل");
  }
}
