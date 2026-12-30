// Definitions of the five admin-managed content blocks of the /gamenet page.
// Everything here is plain data (no database, no Next imports): the storage layer builds its SQL
// from it, the validator checks input against it and the tests read it. Table and column names
// come ONLY from these constants, never from request input, so building SQL from them is safe.
//
// Colors are stored as a TOKEN (see ACCENT_COLORS), not as Tailwind class strings: Tailwind only
// generates classes it finds in the source files, so classes typed by an admin at runtime would
// never be styled. The front-end maps each token to fixed classes.

export const RESOURCE_NAMES = ["slides", "news", "games", "events", "videos", "menu"] as const;
export type ResourceName = (typeof RESOURCE_NAMES)[number];
export const isResourceName = (v: unknown): v is ResourceName =>
  typeof v === "string" && (RESOURCE_NAMES as readonly string[]).includes(v);

export const ACCENT_COLORS = ["cyan", "fuchsia", "amber", "rose", "emerald", "violet"] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];

// open = registration open, almost_full = few places left, full = no places, closed = registration
// closed, finished = already happened (hidden from the public page, kept for the admin).
export const EVENT_STATUSES = ["open", "almost_full", "full", "closed", "finished"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const VIDEO_CATEGORIES = ["gamenet", "cafe"] as const;
export type VideoCategory = (typeof VIDEO_CATEGORIES)[number];

// Café menu categories (their titles/themes live in lib/menu.ts; the items are managed in the dashboard).
export const MENU_CATEGORY_IDS = ["cold", "hot", "food"] as const;
export type MenuCategoryId = (typeof MENU_CATEGORY_IDS)[number];

// site = visitors register on the site (SMS-verified); link = the button just opens buttonLink.
export const REGISTRATION_MODES = ["site", "link"] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];

export type FieldKind =
  | "text" // single-line text
  | "link" // "/path", "#anchor" or https://...
  | "image" // "/path" or https://...
  | "enum"
  | "int"
  | "datetime"
  | "clip" // slider background: direct video file (https .mp4/.webm/.ogg link or an upload) or a YouTube link
  | "video" // pasted video link / iframe code -> source_url + provider + embed_url
  | "readonlyText" // returned to clients, never accepted from them
  | "readonlyInt";

export type FieldSpec = {
  key: string; // camelCase name used in the JSON API
  column: string; // snake_case column
  kind: FieldKind;
  label: string; // Persian name used in error messages
  min?: number; // text: min length (default 1 unless optional) / int: min value
  max?: number; // text: max length / int: max value
  optional?: boolean; // text, link, image: may be empty
  nullable?: boolean; // int: may be null
  values?: readonly string[]; // enum
  default?: string | number; // used when the field is missing on create
  defaultNow?: boolean; // datetime: the database default (now) is used when missing on create
  select?: string; // read-only computed column: SQL expression, selected as `column`
  pattern?: RegExp; // text
  patternError?: string;
};

export type ResourceDef = {
  name: ResourceName;
  table: string;
  manualOrder: boolean; // has sort_order + the reorder endpoint
  orderBy: string; // SQL ORDER BY (constant)
  publicFilter?: string; // extra SQL condition for the public page (constant)
  publicLimit?: number;
  fields: FieldSpec[];
  // Cross-field rule, run on the complete (merged) record. Returns an error or null.
  check?: (record: Record<string, unknown>) => { field: string; error: string } | null;
};

const text = (key: string, column: string, label: string, max: number, extra: Partial<FieldSpec> = {}): FieldSpec => ({
  key, column, kind: "text", label, max, ...extra,
});

const slides: ResourceDef = {
  name: "slides",
  table: "gamenet_slides",
  manualOrder: true,
  orderBy: "sort_order, created_at",
  fields: [
    text("badge", "badge", "برچسب", 60, { optional: true }),
    text("title", "title", "عنوان", 160),
    text("description", "description", "توضیحات", 400, { optional: true }),
    text("buttonText", "button_text", "متن دکمه", 40, { optional: true }),
    { key: "buttonLink", column: "button_link", kind: "link", label: "لینک دکمه", optional: true },
    // The slide plays this clip automatically (muted, looping); the poster shows while it loads and
    // is used on its own when there is no clip.
    { key: "videoUrl", column: "video_url", kind: "clip", label: "ویدیوی اسلاید", optional: true },
    { key: "posterUrl", column: "poster_url", kind: "image", label: "تصویر پوستر", optional: true },
  ],
  check: (r) => {
    if (!r.videoUrl && !r.posterUrl) return { field: "videoUrl", error: "برای هر اسلاید ویدیو یا تصویر پوستر لازم است." };
    if ((r.buttonText !== "") !== (r.buttonLink !== "")) {
      return { field: "buttonLink", error: "متن دکمه و لینک دکمه باید با هم وارد شوند (یا هر دو خالی باشند)." };
    }
    return null;
  },
};

const news: ResourceDef = {
  name: "news",
  table: "gamenet_news",
  manualOrder: false,
  orderBy: "published_at DESC, created_at DESC",
  publicLimit: 30,
  fields: [
    text("category", "category", "دسته‌بندی", 40),
    { key: "color", column: "color", kind: "enum", label: "رنگ", values: ACCENT_COLORS, default: "cyan" },
    text("title", "title", "عنوان", 160),
    text("summary", "summary", "خلاصه خبر", 600),
    text("linkText", "link_text", "متن لینک", 40, { optional: true }),
    { key: "linkUrl", column: "link_url", kind: "link", label: "آدرس لینک", optional: true },
    { key: "publishedAt", column: "published_at", kind: "datetime", label: "تاریخ انتشار", defaultNow: true },
  ],
};

const games: ResourceDef = {
  name: "games",
  table: "gamenet_games",
  manualOrder: true,
  orderBy: "sort_order, created_at",
  fields: [
    text("title", "title", "نام بازی", 120),
    text("category", "category", "ژانر", 40),
    text("description", "description", "توضیحات", 300),
    // The carousel plays this clip automatically (muted, looping, no controls); the picture shows while it
    // loads and is used alone when there is no clip.
    { key: "videoUrl", column: "video_url", kind: "clip", label: "ویدیوی بازی", optional: true },
    { key: "imageUrl", column: "image_url", kind: "image", label: "تصویر بازی", optional: true },
  ],
  check: (r) => (!r.videoUrl && !r.imageUrl ? { field: "videoUrl", error: "برای هر بازی ویدیو یا تصویر لازم است." } : null),
};

// Places taken by registrations made on the site: confirmed ones plus pending ones still inside
// their hold time (a pending registration past its deadline no longer holds a place).
const SITE_REGISTRATIONS = `(SELECT COUNT(*) FROM gamenet_event_registrations r
  WHERE r.event_id = gamenet_events.id AND (r.status = 'confirmed' OR (r.status = 'pending' AND r.expires_at > now())))`;

const events: ResourceDef = {
  name: "events",
  table: "gamenet_events",
  manualOrder: false,
  orderBy: "start_at ASC, created_at",
  publicFilter: "status <> 'finished'",
  publicLimit: 30,
  fields: [
    { key: "status", column: "status", kind: "enum", label: "وضعیت", values: EVENT_STATUSES, default: "open" },
    text("gameName", "game_name", "نام بازی", 80),
    text("title", "title", "عنوان", 160),
    text("description", "description", "توضیحات", 500),
    { key: "prizePool", column: "prize_pool", kind: "int", label: "مجموع جوایز (تومان)", min: 0, max: 10_000_000_000, nullable: true },
    { key: "capacityTotal", column: "capacity_total", kind: "int", label: "ظرفیت کل", min: 1, max: 10_000, nullable: true },
    { key: "capacityFilled", column: "capacity_filled", kind: "int", label: "ثبت‌نام دستی (حضوری/تلفنی)", min: 0, max: 10_000, default: 0 },
    { key: "startAt", column: "start_at", kind: "datetime", label: "زمان شروع" },
    { key: "accent", column: "accent", kind: "enum", label: "رنگ", values: ACCENT_COLORS, default: "cyan" },
    { key: "registration", column: "registration", kind: "enum", label: "نوع ثبت‌نام", values: REGISTRATION_MODES, default: "site" },
    text("buttonText", "button_text", "متن دکمه", 40, { default: "ثبت‌نام" }),
    { key: "buttonLink", column: "button_link", kind: "link", label: "لینک دکمه", optional: true, default: "" },
    // Read-only, computed by the database:
    { key: "registeredCount", column: "registered_count", kind: "readonlyInt", label: "ثبت‌نام در سایت", select: SITE_REGISTRATIONS },
    { key: "spotsTaken", column: "spots_taken", kind: "readonlyInt", label: "ظرفیت پرشده", select: `(capacity_filled + ${SITE_REGISTRATIONS})` },
  ],
  check: (r) => {
    const total = r.capacityTotal;
    const filled = r.capacityFilled;
    if (typeof total === "number" && typeof filled === "number" && filled > total)
      return { field: "capacityFilled", error: "ثبت‌نام دستی نمی‌تواند بیشتر از ظرفیت کل باشد." };
    if (r.registration === "link" && !r.buttonLink)
      return { field: "buttonLink", error: "برای نوع «ارجاع به لینک»، لینک دکمه را وارد کنید." };
    return null;
  },
};

const videos: ResourceDef = {
  name: "videos",
  table: "gamenet_videos",
  manualOrder: true,
  orderBy: "sort_order, created_at",
  fields: [
    text("title", "title", "عنوان ویدیو", 160),
    { key: "category", column: "category", kind: "enum", label: "دسته‌بندی", values: VIDEO_CATEGORIES, default: "gamenet" },
    { key: "sourceUrl", column: "source_url", kind: "video", label: "لینک ویدیو" },
    { key: "provider", column: "provider", kind: "readonlyText", label: "منبع" },
    { key: "embedUrl", column: "embed_url", kind: "readonlyText", label: "آدرس پخش" },
    { key: "thumbnailUrl", column: "thumbnail_url", kind: "image", label: "تصویر کاور", optional: true },
    text("duration", "duration", "مدت ویدیو", 8, {
      optional: true,
      pattern: /^\d{1,2}:\d{2}(:\d{2})?$/,
      patternError: "مدت ویدیو را به شکل 02:45 وارد کنید.",
    }),
    { key: "views", column: "views", kind: "readonlyInt", label: "بازدید" },
  ],
};

const menu: ResourceDef = {
  name: "menu",
  table: "cafe_items",
  manualOrder: true,
  // Categories keep the order of the café page; inside a category the admin's order applies.
  orderBy: "CASE category WHEN 'cold' THEN 0 WHEN 'hot' THEN 1 ELSE 2 END, sort_order, created_at",
  fields: [
    { key: "category", column: "category", kind: "enum", label: "دسته", values: MENU_CATEGORY_IDS, default: "cold" },
    text("name", "name", "نام محصول", 80),
    { key: "price", column: "price", kind: "int", label: "قیمت (تومان)", min: 0, max: 100_000_000 },
    text("description", "description", "توضیحات", 200, { optional: true }),
  ],
};

export const RESOURCES: Record<ResourceName, ResourceDef> = { slides, news, games, events, videos, menu };

// Every table column that can hold the address of an uploaded file (used by the media clean-up).
export function mediaReferences(): { table: string; column: string }[] {
  const out: { table: string; column: string }[] = [];
  for (const def of Object.values(RESOURCES)) {
    for (const f of def.fields) {
      if (f.kind === "image" || f.kind === "clip" || f.kind === "video" || f.key === "embedUrl") out.push({ table: def.table, column: f.column });
    }
  }
  return out;
}
