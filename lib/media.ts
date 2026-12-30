// Uploaded images and video clips (admin dashboard). Pure helpers: no database, no Next.
//
// Files are stored in PostgreSQL in fixed-size chunks (see lib/storage/media.ts) so uploads work on
// any host, including serverless platforms with a small request-body limit: the browser sends the
// file piece by piece (MEDIA_CHUNK_BYTES each) and the public route serves it with Range support,
// which video players need. The kind of a file is decided by its CONTENT (magic bytes), never by
// the file name or the Content-Type the browser claims.

export const MEDIA_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MiB: well under the 4.5 MB body limit of serverless hosts

const intEnv = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v && Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};
// Limits in MB; override with MEDIA_MAX_IMAGE_MB / MEDIA_MAX_VIDEO_MB.
export const MEDIA_MAX_IMAGE_BYTES = intEnv(process.env.MEDIA_MAX_IMAGE_MB, 10) * 1024 * 1024;
export const MEDIA_MAX_VIDEO_BYTES = intEnv(process.env.MEDIA_MAX_VIDEO_MB, 100) * 1024 * 1024;

export type MediaKind = "image" | "video";
export type MediaInfo = { kind: MediaKind; mime: string; ext: string };

const startsWith = (b: Uint8Array, sig: number[], offset = 0) => sig.every((x, i) => b[offset + i] === x);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...Array.from(b.slice(from, to)));

// Recognises the formats browsers can show. SVG is deliberately NOT accepted (it can carry scripts).
export function sniffMedia(b: Uint8Array): MediaInfo | null {
  if (b.length < 12) return null;
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: "image", mime: "image/png", ext: "png" };
  if (startsWith(b, [0xff, 0xd8, 0xff])) return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (ascii(b, 0, 4) === "GIF8") return { kind: "image", mime: "image/gif", ext: "gif" };
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return { kind: "image", mime: "image/webp", ext: "webp" };
  if (ascii(b, 4, 8) === "ftyp") {
    const brand = ascii(b, 8, 12);
    if (brand === "avif" || brand === "avis") return { kind: "image", mime: "image/avif", ext: "avif" };
    return { kind: "video", mime: "video/mp4", ext: "mp4" }; // isom, mp41, mp42, avc1, M4V ...
  }
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return { kind: "video", mime: "video/webm", ext: "webm" };
  if (ascii(b, 0, 4) === "OggS") return { kind: "video", mime: "video/ogg", ext: "ogv" };
  return null;
}

export const maxBytesFor = (kind: MediaKind) => (kind === "image" ? MEDIA_MAX_IMAGE_BYTES : MEDIA_MAX_VIDEO_BYTES);
export const chunkCount = (size: number) => Math.ceil(size / MEDIA_CHUNK_BYTES);
// Exact size the chunk at `index` must have (every chunk is full except the last one).
export const expectedChunkSize = (size: number, index: number) =>
  index < chunkCount(size) - 1 ? MEDIA_CHUNK_BYTES : size - MEDIA_CHUNK_BYTES * (chunkCount(size) - 1);

// Public address of an uploaded file. The extension is cosmetic (players and the URL validators like it).
export const mediaUrl = (id: string, ext: string) => `/api/media/${id}.${ext}`;
const MEDIA_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[a-z0-9]{2,5}$/i;
export const parseMediaFile = (file: string): string | null => MEDIA_FILE.exec(file)?.[1].toLowerCase() ?? null;

// "bytes=START-END" / "bytes=START-" / "bytes=-SUFFIX" → inclusive byte range, or null (invalid).
export function parseRange(header: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "") || size <= 0) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    if (suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start <= end && start < size ? { start, end } : null;
}
