// Browser side of the admin upload (see app/api/admin/media): sends a file in chunks, so it works
// on hosts with a small request-body limit, and reports progress.
import { MEDIA_CHUNK_BYTES } from "./media";

export type UploadResult = { url: string; kind: "image" | "video" };

async function call(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(url, init);
  if (res.status === 401) window.location.href = "/admin/login";
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

export async function uploadMedia(file: File, onProgress?: (percent: number) => void): Promise<UploadResult> {
  const init = await call("/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: file.name, size: file.size }),
  });
  if (!init.ok) throw new Error(init.data.error ?? "شروع آپلود انجام نشد.");
  const { id, chunkSize, chunks } = init.data as { id: string; chunkSize: number; chunks: number };
  const size = Number(chunkSize) || MEDIA_CHUNK_BYTES;

  for (let i = 0; i < chunks; i++) {
    const body = file.slice(i * size, Math.min(file.size, (i + 1) * size));
    let sent = false;
    for (let attempt = 0; attempt < 3 && !sent; attempt++) {
      try {
        const r = await call(`/api/admin/media/${id}/chunks/${i}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body });
        if (r.ok) sent = true;
        else if (r.status < 500) throw new Error(r.data.error ?? "آپلود انجام نشد."); // refused (type, size...): retrying cannot help
      } catch (e) {
        if (e instanceof Error && e.message !== "Failed to fetch" && !/network/i.test(e.message)) throw e;
      }
      if (!sent && attempt < 2) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
    if (!sent) throw new Error("ارسال فایل قطع شد. اتصال اینترنت را بررسی و دوباره تلاش کنید.");
    onProgress?.(Math.round(((i + 1) / chunks) * 100));
  }

  const done = await call(`/api/admin/media/${id}/complete`, { method: "POST" });
  if (!done.ok) throw new Error(done.data.error ?? "تکمیل آپلود انجام نشد.");
  return { url: String(done.data.url), kind: done.data.kind === "video" ? "video" : "image" };
}
