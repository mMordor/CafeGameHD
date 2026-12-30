import { cleanText } from "@/lib/gamenet/parse";
import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { MEDIA_CHUNK_BYTES, MEDIA_MAX_IMAGE_BYTES, MEDIA_MAX_VIDEO_BYTES, chunkCount } from "@/lib/media";
import { getMediaStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

// Step 1 of an upload (admin only). Body: { filename, size }. The browser then PUTs the file in
// chunks of `chunkSize` bytes (chunk 0 first) and finishes with POST .../complete.
export async function POST(req: Request) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;

  const size = body.value.size;
  const filename = typeof body.value.filename === "string" ? cleanText(body.value.filename).slice(0, 200) : "";
  if (!filename || typeof size !== "number" || !Number.isInteger(size) || size < 1) {
    return jsonError(400, "VALIDATION", "نام یا اندازه‌ی فایل نامعتبر است.");
  }
  const max = Math.max(MEDIA_MAX_IMAGE_BYTES, MEDIA_MAX_VIDEO_BYTES);
  if (size > max) {
    return jsonError(413, "TOO_LARGE", `حداکثر حجم مجاز ${Math.floor(max / 1024 / 1024)} مگابایت است.`);
  }
  try {
    const id = await getMediaStore().init(filename, size);
    return json({ id, chunkSize: MEDIA_CHUNK_BYTES, chunks: chunkCount(size) }, 201);
  } catch (e) {
    return storageFailure(e, "فایل");
  }
}
