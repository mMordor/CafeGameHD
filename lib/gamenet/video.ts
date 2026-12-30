// Turns whatever an admin pastes for a video (a watch link, a short link, or the whole <iframe>
// code from Aparat/YouTube) into a SAFE player address. Only three kinds of source are accepted,
// so the page can never be made to embed an arbitrary site:
//   aparat  -> https://www.aparat.com/video/video/embed/videohash/<hash>/vt/frame
//   youtube -> https://www.youtube-nocookie.com/embed/<id>
//   file    -> an https .mp4/.webm/.ogg link, or a local /videos/... file (played with <video>)

export type VideoProvider = "aparat" | "youtube" | "file";
export type ParsedVideo = { provider: VideoProvider; embedUrl: string };

const APARAT_HOSTS = new Set(["aparat.com", "www.aparat.com"]);
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const APARAT_HASH = /^[A-Za-z0-9]{3,20}$/;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const FILE_EXT = /\.(mp4|webm|ogg)$/i;
const LOCAL_FILE = /^\/(?!\/)[^\s\\?#]+\.(mp4|webm|ogg)$/i;

// A pasted <iframe ... src="..."> becomes just its src.
function unwrapIframe(raw: string): string {
  if (!/<iframe/i.test(raw)) return raw;
  const m = raw.match(/\ssrc\s*=\s*["']([^"']+)["']/i);
  return m ? m[1] : raw;
}

export function parseVideoUrl(input: string): ParsedVideo | null {
  const raw = unwrapIframe(input.trim()).trim();
  if (!raw || raw.length > 600) return null;

  if (LOCAL_FILE.test(raw)) return { provider: "file", embedUrl: raw };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (APARAT_HOSTS.has(host)) {
    let hash: string | undefined;
    if (parts[0] === "v") hash = parts[1];
    else if (parts[0] === "video" && parts[1] === "video" && parts[2] === "embed" && parts[3] === "videohash") hash = parts[4];
    if (hash && APARAT_HASH.test(hash)) {
      return { provider: "aparat", embedUrl: `https://www.aparat.com/video/video/embed/videohash/${hash}/vt/frame` };
    }
    return null;
  }

  if (host === "youtu.be" || YOUTUBE_HOSTS.has(host)) {
    let id: string | null | undefined;
    if (host === "youtu.be") id = parts[0];
    else if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["embed", "shorts", "live", "v"].includes(parts[0])) id = parts[1];
    if (id && YOUTUBE_ID.test(id)) return { provider: "youtube", embedUrl: `https://www.youtube-nocookie.com/embed/${id}` };
    return null;
  }

  if (FILE_EXT.test(url.pathname)) return { provider: "file", embedUrl: url.href };
  return null;
}

// Slider backgrounds accept only a direct video FILE (they autoplay muted in a <video> tag):
// an https .mp4/.webm/.ogg address or an uploaded/local file. Returns the clean address or null.
export function parseVideoFileUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw || raw.length > 500) return null;
  if (LOCAL_FILE.test(raw)) return raw;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && FILE_EXT.test(url.pathname) ? url.href : null;
  } catch {
    return null;
  }
}

// YouTube video id of an embed address produced by parseClipUrl()/parseVideoUrl(), or null.
export function youtubeEmbedId(url: string): string | null {
  const m = /^https:\/\/www\.youtube-nocookie\.com\/embed\/([A-Za-z0-9_-]{11})$/.exec(url.trim());
  return m ? m[1] : null;
}

// Slider backgrounds (muted, looping, no controls): a direct video file (mp4/webm/ogg, https link or an
// upload) or a YouTube link. YouTube is returned in its canonical embed form. Aparat is NOT accepted: its
// player cannot be told to loop without controls.
export function parseClipUrl(input: string): string | null {
  const file = parseVideoFileUrl(input);
  if (file) return file;
  const parsed = parseVideoUrl(input);
  return parsed && parsed.provider === "youtube" ? parsed.embedUrl : null;
}
