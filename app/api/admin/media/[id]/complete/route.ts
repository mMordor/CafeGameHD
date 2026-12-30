import { guard } from "@/lib/guard";
import { json, jsonError, storageFailure } from "@/lib/http";
import { mediaUrl, sniffMedia } from "@/lib/media";
import { getMediaStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

// Step 3: checks that every chunk arrived (count and total bytes) and publishes the file.
// Returns the address to put in the content field.
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  try {
    const store = getMediaStore();
    const r = await store.complete(params.id);
    if (!r.ok) {
      return r.reason === "NOT_FOUND"
        ? jsonError(404, "NOT_FOUND", "آپلود پیدا نشد.")
        : jsonError(409, "INCOMPLETE", "آپلود کامل نشده است؛ دوباره تلاش کنید.");
    }
    const first = await store.readChunk(r.meta.id, 0);
    const info = first ? sniffMedia(new Uint8Array(first)) : null;
    const ext = info?.ext ?? (r.meta.kind === "video" ? "mp4" : "jpg");
    return json({ id: r.meta.id, url: mediaUrl(r.meta.id, ext), kind: r.meta.kind, size: r.meta.size });
  } catch (e) {
    return storageFailure(e, "فایل");
  }
}
