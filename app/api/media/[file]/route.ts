import { MEDIA_CHUNK_BYTES, parseMediaFile, parseRange } from "@/lib/media";
import { getMediaStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

// Public: serves an uploaded image / video clip. Range requests are supported (video players need
// them to start playing and to seek) by reading only the chunks the requested bytes live in.
async function serve(req: Request, file: string, head: boolean): Promise<Response> {
  const id = parseMediaFile(file);
  if (!id) return new Response("Not found", { status: 404 });
  const store = getMediaStore();
  let meta;
  try {
    meta = await store.getMeta(id);
  } catch {
    return new Response("Service unavailable", { status: 503 });
  }
  if (!meta || !meta.complete || !meta.mime) return new Response("Not found", { status: 404 });

  const headers: Record<string, string> = {
    "Content-Type": meta.mime,
    "Accept-Ranges": "bytes",
    // The id never points at different bytes, so browsers and CDNs may keep it forever.
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
    ETag: `"${id}"`,
  };
  if (req.headers.get("if-none-match") === headers.ETag) return new Response(null, { status: 304, headers });

  const rangeHeader = req.headers.get("range");
  let start = 0;
  let end = meta.size - 1;
  let status = 200;
  if (rangeHeader) {
    const r = parseRange(rangeHeader, meta.size);
    if (!r) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${meta.size}` } });
    start = r.start;
    end = r.end;
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${meta.size}`;
  }
  headers["Content-Length"] = String(end - start + 1);
  if (head) return new Response(null, { status, headers });

  let pos = start;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (pos > end) return controller.close();
      const idx = Math.floor(pos / MEDIA_CHUNK_BYTES);
      const chunk = await store.readChunk(id, idx);
      if (!chunk) return controller.error(new Error("media chunk missing"));
      const base = idx * MEDIA_CHUNK_BYTES;
      const to = Math.min(chunk.length, end - base + 1);
      controller.enqueue(new Uint8Array(chunk.subarray(pos - base, to)));
      pos = base + to;
    },
  });
  return new Response(body, { status, headers });
}

export async function GET(req: Request, { params }: { params: { file: string } }) {
  return serve(req, params.file, false);
}
export async function HEAD(req: Request, { params }: { params: { file: string } }) {
  return serve(req, params.file, true);
}
