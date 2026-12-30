// Pure tests (no database): validation of admin input and the video link parser.
import test from "node:test";
import assert from "node:assert/strict";
import { checkMerged, parseResource } from "../lib/gamenet/parse";
import { RESOURCES, RESOURCE_NAMES, isResourceName } from "../lib/gamenet/resources";
import { seedData } from "../lib/gamenet/seedData";
import { parseClipUrl, parseVideoUrl, youtubeEmbedId } from "../lib/gamenet/video";

const slide = (over: Record<string, unknown> = {}) => ({
  badge: "تازه", title: "عنوان اسلاید", description: "توضیح", buttonText: "رزرو", buttonLink: "/reserve", posterUrl: "/images/about/1big.jpg", ...over,
});
const event = (over: Record<string, unknown> = {}) => ({
  gameName: "Valorant", title: "تورنمنت", description: "توضیح", startAt: "2031-05-01T10:30:00Z", ...over,
});

test("resource names are whitelisted", () => {
  assert.equal(isResourceName("slides"), true);
  assert.equal(isResourceName("users; DROP TABLE reservations"), false);
  assert.equal(isResourceName(undefined), false);
  assert.deepEqual([...RESOURCE_NAMES].sort(), Object.keys(RESOURCES).sort());
});

test("slides: a valid slide parses into snake_case columns", () => {
  const r = parseResource(RESOURCES.slides, slide(), "create");
  assert.ok(r.ok);
  assert.equal(r.columns.title, "عنوان اسلاید");
  assert.equal(r.columns.poster_url, "/images/about/1big.jpg");
  assert.equal(r.columns.button_link, "/reserve");
});

test("slides: required fields, button pair and unsafe links are rejected", () => {
  const missing = parseResource(RESOURCES.slides, slide({ title: "  " }), "create");
  assert.ok(!missing.ok && missing.field === "title");
  const noMedia = parseResource(RESOURCES.slides, { title: "x" }, "create");
  assert.ok(!noMedia.ok && noMedia.field === "videoUrl", "a slide needs a clip or a poster");
  assert.ok(parseResource(RESOURCES.slides, { title: "x", videoUrl: "/api/media/0b9a1f0e-1c5d-4e8a-9a55-3b1f2d6c7e11.mp4" }, "create").ok, "clip only is fine");
  assert.ok(parseResource(RESOURCES.slides, { title: "x", posterUrl: "/images/a.jpg" }, "create").ok, "poster only is fine");
  for (const bad of ["https://www.aparat.com/v/abc123", "https://x.example/a.html", "http://x.example/a.mp4", "/images/a.jpg", "javascript:alert(1)", "https://evil.example/watch?v=dQw4w9WgXcQ"]) {
    const r = parseResource(RESOURCES.slides, { title: "x", videoUrl: bad }, "create");
    assert.ok(!r.ok && r.field === "videoUrl", bad);
  }
  // a YouTube link is accepted and stored in its embed form (the slider turns it into a silent looping player)
  const yt = parseResource(RESOURCES.slides, { title: "x", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5" }, "create");
  assert.ok(yt.ok);
  assert.equal(yt.columns.video_url, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.ok(parseResource(RESOURCES.slides, { title: "x", videoUrl: "https://cdn.example.com/bg.webm" }, "create").ok);
  const pair = parseResource(RESOURCES.slides, slide({ buttonLink: "" }), "create");
  assert.ok(!pair.ok && pair.field === "buttonLink");
  const both = parseResource(RESOURCES.slides, slide({ buttonText: "", buttonLink: "" }), "create");
  assert.ok(both.ok);
  for (const bad of ["javascript:alert(1)", "//evil.example/x", "http://insecure.example/a.jpg", "data:image/png;base64,AAAA", "/a b"]) {
    const r = parseResource(RESOURCES.slides, slide({ posterUrl: bad }), "create");
    assert.ok(!r.ok && r.field === "posterUrl", bad);
  }
  assert.ok(parseResource(RESOURCES.slides, slide({ buttonLink: "#tournaments" }), "create").ok); // anchors are fine for links
  assert.ok(!parseResource(RESOURCES.slides, slide({ posterUrl: "#x" }), "create").ok); // ...but not for images
  assert.ok(parseResource(RESOURCES.slides, slide({ posterUrl: "https://cdn.example.com/a.jpg" }), "create").ok);
});

test("text is cleaned: control and bidi characters removed, whitespace collapsed", () => {
  const r = parseResource(RESOURCES.slides, slide({ title: "  سلام\u202E   دنیا\n\n  " }), "create");
  assert.ok(r.ok);
  assert.equal(r.columns.title, "سلام دنیا");
  const long = parseResource(RESOURCES.slides, slide({ title: "x".repeat(161) }), "create");
  assert.ok(!long.ok && long.field === "title");
  const notText = parseResource(RESOURCES.slides, slide({ title: 42 }), "create");
  assert.ok(!notText.ok);
});

test("update mode only validates and returns the fields that were sent", () => {
  const r = parseResource(RESOURCES.slides, { isActive: false }, "update");
  assert.ok(r.ok);
  assert.deepEqual(r.columns, { is_active: false });
  const bad = parseResource(RESOURCES.slides, { isActive: "no" }, "update");
  assert.ok(!bad.ok && bad.field === "isActive");
  const empty = parseResource(RESOURCES.slides, {}, "update");
  assert.ok(empty.ok && Object.keys(empty.columns).length === 0);
  // readonly / unknown fields in the body are ignored, never written
  const sneaky = parseResource(RESOURCES.videos, { views: 999999, provider: "x", id: "y", is_active: false }, "update");
  assert.ok(sneaky.ok && Object.keys(sneaky.columns).length === 0);
});

test("update + checkMerged: changing only one half of the button pair is caught", () => {
  const patch = parseResource(RESOURCES.slides, { buttonText: "" }, "update");
  assert.ok(patch.ok);
  const stored = { ...slide(), buttonText: "رزرو", buttonLink: "/reserve" };
  const bad = checkMerged(RESOURCES.slides, { ...stored, ...patch.record });
  assert.ok(bad && bad.field === "buttonLink");
  assert.equal(checkMerged(RESOURCES.slides, stored), null);
});

test("news: color must be a known token, publishedAt is optional (database default) and normalised", () => {
  const base = { category: "خبر", title: "t", summary: "s" };
  const ok = parseResource(RESOURCES.news, base, "create");
  assert.ok(ok.ok);
  assert.equal(ok.columns.color, "cyan");
  assert.ok(!("published_at" in ok.columns));
  assert.ok(!parseResource(RESOURCES.news, { ...base, color: "text-red-500 bg-red-500/10" }, "create").ok);
  const dated = parseResource(RESOURCES.news, { ...base, publishedAt: "2031-01-02T03:04:05+03:30" }, "create");
  assert.ok(dated.ok);
  assert.equal(dated.columns.published_at, "2031-01-01T23:34:05.000Z");
  assert.ok(!parseResource(RESOURCES.news, { ...base, publishedAt: "yesterday" }, "create").ok);
  assert.ok(!parseResource(RESOURCES.news, { ...base, publishedAt: "1999-01-01" }, "create").ok);
});

test("events: defaults, number parsing (Persian digits, separators) and capacity rule", () => {
  const ok = parseResource(RESOURCES.events, event(), "create");
  assert.ok(ok.ok);
  assert.equal(ok.columns.status, "open");
  assert.equal(ok.columns.button_link, "");
  assert.equal(ok.columns.registration, "site");
  assert.equal(ok.columns.button_text, "ثبت‌نام");
  assert.equal(ok.columns.capacity_filled, 0);
  assert.equal(ok.columns.prize_pool, null);
  assert.equal(ok.columns.capacity_total, null);

  const prize = parseResource(RESOURCES.events, event({ prizePool: "۳۵,۰۰۰,۰۰۰" }), "create");
  assert.ok(prize.ok);
  assert.equal(prize.columns.prize_pool, 35000000);

  assert.ok(!parseResource(RESOURCES.events, event({ prizePool: -1 }), "create").ok);
  assert.ok(!parseResource(RESOURCES.events, event({ prizePool: 1.5 }), "create").ok);
  assert.ok(!parseResource(RESOURCES.events, event({ status: "soon" }), "create").ok);
  assert.ok(!parseResource(RESOURCES.events, event({ startAt: undefined }), "create").ok);

  const over = parseResource(RESOURCES.events, event({ capacityTotal: 16, capacityFilled: 17 }), "create");
  assert.ok(!over.ok && over.field === "capacityFilled");
  assert.ok(parseResource(RESOURCES.events, event({ capacityTotal: 16, capacityFilled: 16 }), "create").ok);

  // "link" registration needs a link; "site" does not
  const noLink = parseResource(RESOURCES.events, event({ registration: "link" }), "create");
  assert.ok(!noLink.ok && noLink.field === "buttonLink");
  assert.ok(parseResource(RESOURCES.events, event({ registration: "link", buttonLink: "https://forms.example.com/x" }), "create").ok);
  assert.ok(!parseResource(RESOURCES.events, event({ registration: "email" }), "create").ok);
  // the computed counters can never be written by a client
  const sneaky = parseResource(RESOURCES.events, event({ spotsTaken: 0, registeredCount: 99 }), "create");
  assert.ok(sneaky.ok && !("spots_taken" in sneaky.columns) && !("registered_count" in sneaky.columns));

  // update: lowering the total below the stored filled count is caught on the merged record
  const patch = parseResource(RESOURCES.events, { capacityTotal: 4 }, "update");
  assert.ok(patch.ok);
  const bad = checkMerged(RESOURCES.events, { ...event(), capacityTotal: 16, capacityFilled: 10, ...patch.record });
  assert.ok(bad && bad.field === "capacityFilled");
});

test("videos: the link is parsed on the server; provider and embedUrl cannot be forced by the client", () => {
  const r = parseResource(RESOURCES.videos, { title: "ویدیو", sourceUrl: "https://www.aparat.com/v/rqi5u7c", provider: "file", embedUrl: "https://evil.example" }, "create");
  assert.ok(r.ok);
  assert.equal(r.columns.provider, "aparat");
  assert.equal(r.columns.embed_url, "https://www.aparat.com/video/video/embed/videohash/rqi5u7c/vt/frame");
  assert.equal(r.columns.source_url, "https://www.aparat.com/v/rqi5u7c");
  assert.equal(r.columns.category, "gamenet");
  assert.equal(r.columns.duration, "");

  assert.ok(!parseResource(RESOURCES.videos, { title: "x", sourceUrl: "https://evil.example/watch" }, "create").ok);
  assert.ok(!parseResource(RESOURCES.videos, { title: "x" }, "create").ok);
  assert.ok(!parseResource(RESOURCES.videos, { title: "x", sourceUrl: "https://www.aparat.com/v/rqi5u7c", duration: "abc" }, "create").ok);
  assert.ok(parseResource(RESOURCES.videos, { title: "x", sourceUrl: "https://www.aparat.com/v/rqi5u7c", duration: "02:45" }, "create").ok);

  // pasting the whole iframe code works and stores the clean embed address
  const iframe = `<iframe src="https://www.aparat.com/video/video/embed/videohash/rqi5u7c/vt/frame?titleShow=true" allowFullScreen></iframe>`;
  const p = parseResource(RESOURCES.videos, { title: "x", sourceUrl: iframe }, "create");
  assert.ok(p.ok);
  assert.equal(p.columns.source_url, "https://www.aparat.com/video/video/embed/videohash/rqi5u7c/vt/frame");

  // changing the link on update recomputes provider + embed_url
  const up = parseResource(RESOURCES.videos, { sourceUrl: "https://youtu.be/dQw4w9WgXcQ" }, "update");
  assert.ok(up.ok);
  assert.equal(up.columns.provider, "youtube");
});

test("parseVideoUrl: accepted sources and rejected ones", () => {
  const embedA = "https://www.aparat.com/video/video/embed/videohash/abc123/vt/frame";
  assert.deepEqual(parseVideoUrl("https://www.aparat.com/v/abc123"), { provider: "aparat", embedUrl: embedA });
  assert.deepEqual(parseVideoUrl("https://aparat.com/v/abc123?playlist=1"), { provider: "aparat", embedUrl: embedA });
  assert.deepEqual(parseVideoUrl(embedA), { provider: "aparat", embedUrl: embedA });

  const embedY = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ";
  for (const u of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://m.youtube.com/shorts/dQw4w9WgXcQ",
  ]) assert.deepEqual(parseVideoUrl(u), { provider: "youtube", embedUrl: embedY }, u);

  assert.deepEqual(parseVideoUrl("https://cdn.example.com/clips/a.MP4"), { provider: "file", embedUrl: "https://cdn.example.com/clips/a.MP4" });
  assert.deepEqual(parseVideoUrl("/videos/intro.webm"), { provider: "file", embedUrl: "/videos/intro.webm" });

  for (const bad of [
    "", "not a url", "http://www.aparat.com/v/abc123", "https://evil.example/v/abc123", "https://www.aparat.com.evil.example/v/abc123",
    "https://www.aparat.com/v/a", "https://www.youtube.com/watch?v=short", "https://evil.example/a.mp4.html",
    "javascript:alert(1)", "//evil.example/a.mp4", "https://example.com/page",
  ]) assert.equal(parseVideoUrl(bad), null, bad);
});

test("starter content passes the same validation as typed content", () => {
  const data = seedData(new Date("2031-01-01T00:00:00Z"));
  for (const name of RESOURCE_NAMES) {
    assert.ok(data[name].length > 0, name);
    for (const item of data[name]) {
      const r = parseResource(RESOURCES[name], item, "create");
      assert.ok(r.ok, `${name}: ${r.ok ? "" : `${r.field} ${r.error}`}`);
    }
  }
  // events start in the future on a Thursday at 14:00 / 17:00 Tehran time
  for (const e of data.events) {
    const d = new Date(String(e.startAt));
    assert.equal(d.getUTCDay(), 4);
    assert.ok(d.getTime() > new Date("2031-01-01T00:00:00Z").getTime());
  }
  assert.equal(new Date(String(data.events[0].startAt)).getUTCHours(), 10);
  assert.equal(new Date(String(data.events[1].startAt)).getUTCHours(), 13);
});

test("clip links (slider backgrounds): files and YouTube only; the embed id can be read back", () => {
  assert.equal(parseClipUrl("https://cdn.example.com/bg.mp4"), "https://cdn.example.com/bg.mp4");
  assert.equal(parseClipUrl("/api/media/0b9a1f0e-1c5d-4e8a-9a55-3b1f2d6c7e11.webm"), "/api/media/0b9a1f0e-1c5d-4e8a-9a55-3b1f2d6c7e11.webm");
  const yt = parseClipUrl("https://youtu.be/dQw4w9WgXcQ");
  assert.equal(yt, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(youtubeEmbedId(yt!), "dQw4w9WgXcQ");
  assert.equal(youtubeEmbedId("https://cdn.example.com/bg.mp4"), null);
  assert.equal(youtubeEmbedId("https://www.youtube-nocookie.com/embed/short"), null);
  for (const bad of ["https://www.aparat.com/v/abc123", "https://example.com/page", "", "http://youtu.be/dQw4w9WgXcQ"]) assert.equal(parseClipUrl(bad), null, bad);
});

test("games: a game needs a clip or a picture; the clip follows the same rules as a slide's", () => {
  const base = { title: "Dota 2", category: "Strategy", description: "توضیح" };
  const none = parseResource(RESOURCES.games, base, "create");
  assert.ok(!none.ok && none.field === "videoUrl");
  assert.ok(parseResource(RESOURCES.games, { ...base, imageUrl: "/images/about/1big.jpg" }, "create").ok, "picture only (as before)");
  const clip = parseResource(RESOURCES.games, { ...base, videoUrl: "https://youtu.be/dQw4w9WgXcQ" }, "create");
  assert.ok(clip.ok);
  assert.equal(clip.columns.video_url, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(clip.columns.image_url, "");
  assert.ok(parseResource(RESOURCES.games, { ...base, videoUrl: "/api/media/0b9a1f0e-1c5d-4e8a-9a55-3b1f2d6c7e11.mp4", imageUrl: "/images/a.jpg" }, "create").ok, "clip + picture");
  for (const bad of ["https://www.aparat.com/v/abc123", "https://x.example/page.html", "javascript:alert(1)"]) {
    const r = parseResource(RESOURCES.games, { ...base, videoUrl: bad }, "create");
    assert.ok(!r.ok && r.field === "videoUrl", bad);
  }
  // update: removing the only picture of a clip-less game is caught on the merged record
  const patch = parseResource(RESOURCES.games, { imageUrl: "" }, "update");
  assert.ok(patch.ok);
  const merged = checkMerged(RESOURCES.games, { ...base, videoUrl: "", imageUrl: "/images/a.jpg", ...patch.record });
  assert.ok(merged && merged.field === "videoUrl");
});
