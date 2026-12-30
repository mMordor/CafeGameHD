import { guard } from "@/lib/guard";
import { json, jsonError, storageFailure } from "@/lib/http";
import { MEDIA_CHUNK_BYTES, chunkCount, expectedChunkSize, maxBytesFor, sniffMedia } from "@/lib/media";
import { getMediaStore } from "@/lib/storage";
import { isUuid } from "@/lib/storage/content";

export const dynamic = "force-dynamic";

// Step 2: uploads one chunk (raw bytes as the request body). Chunk 0 also decides, from the file's
// CONTENT, whether it is an accepted image or video and whether it fits the size limit.
export async function PUT(req: Request, { params }: { params: { id: string; index: string } }) {
  const g = guard(req, { admin: true });
  if (g.res) return g.res;
  const index = Number(params.index);
  if (!isUuid(params.id) || !Number.isInteger(index) || index < 0) return jsonError(404, "NOT_FOUND", "آپلود پیدا نشد.");

  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MEDIA_CHUNK_BYTES) return jsonError(413, "TOO_LARGE", "اندازه‌ی بخش آپلود زیاد است.");

  try {
    const store = getMediaStore();
    const meta = await store.getMeta(params.id);
    if (!meta || meta.complete) return jsonError(404, "NOT_FOUND", "آپلود پیدا نشد.");
    if (index >= chunkCount(meta.size)) return jsonError(400, "VALIDATION", "شماره‌ی بخش نامعتبر است.");

    const data = Buffer.from(await req.arrayBuffer());
    if (data.length !== expectedChunkSize(meta.size, index)) return jsonError(400, "VALIDATION", "اندازه‌ی بخش آپلود درست نیست.");

    if (index === 0) {
      const info = sniffMedia(data);
      if (!info) {
        await store.remove(meta.id);
        return jsonError(415, "UNSUPPORTED", "فقط تصویر (PNG، JPG، WebP، GIF، AVIF) و ویدیو (MP4، WebM، OGG) پذیرفته می‌شود.");
      }
      if (meta.size > maxBytesFor(info.kind)) {
        await store.remove(meta.id);
        return jsonError(413, "TOO_LARGE", `حداکثر حجم ${info.kind === "image" ? "تصویر" : "ویدیو"} ${Math.floor(maxBytesFor(info.kind) / 1024 / 1024)} مگابایت است.`);
      }
      await store.setKind(meta.id, info.kind, info.mime);
    } else if (!meta.kind) {
      return jsonError(409, "ORDER", "ابتدا بخش اول فایل را بفرستید.");
    }

    if (!(await store.putChunk(meta.id, index, data))) return jsonError(404, "NOT_FOUND", "آپلود پیدا نشد.");
    return json({ ok: true });
  } catch (e) {
    return storageFailure(e, "فایل");
  }
}
