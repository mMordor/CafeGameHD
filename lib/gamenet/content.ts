// Read side of the gamenet page: everything the public /gamenet page shows, in one call.
// Server components call getGamenetContent(); the same data is served at GET /api/gamenet.
import { getContentStore } from "../storage";
import { pick, publicEvent } from "./publicEvent";
import type { GamenetContent } from "./types";

export async function getGamenetContent(): Promise<GamenetContent> {
  const store = getContentStore();
  const opts = { activeOnly: true };
  const [slides, news, games, events, videos] = await Promise.all([
    store.list("slides", opts),
    store.list("news", opts),
    store.list("games", opts),
    store.list("events", opts),
    store.list("videos", opts),
  ]);
  return {
    slides: slides.map((r) => pick(r, ["badge", "title", "description", "buttonText", "buttonLink", "videoUrl", "posterUrl"])),
    news: news.map((r) => pick(r, ["category", "color", "title", "summary", "linkText", "linkUrl", "publishedAt"])),
    games: games.map((r) => pick(r, ["title", "category", "description", "videoUrl", "imageUrl"])),
    events: events.map((r) => publicEvent(r)),
    videos: videos.map((r) => pick(r, ["title", "category", "provider", "embedUrl", "thumbnailUrl", "duration", "views"])),
  };
}

// For the page: returns null instead of throwing when the database is unreachable, so /gamenet can
// fall back to its built-in sample content rather than show an error page.
export async function getGamenetContentSafe(): Promise<GamenetContent | null> {
  try {
    return await getGamenetContent();
  } catch (e) {
    console.error(`[gamenet] content unavailable: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
