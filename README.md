# GameZone: gaming lounge website (Next.js 14)

Persian / RTL site for a gaming lounge: interactive PC showcase, live seat reservation confirmed by an SMS
code (no online payment), About page, café menu and a protected staff dashboard.

| Route | What it is |
| --- | --- |
| `/` | Landing page: two big zones that lead to `/gamenet` and `/cafe` |
| `/gamenet` | Gamenet page: slider, news, games showcase, tournaments/events, video gallery (all managed from the admin dashboard) |
| `/reserve` | 3D-style hero, device-type selector (PC / PS5 / ... managed in the dashboard), specs panel, reservation flow |
| `/about` | Editorial About page with a curved card carousel |
| `/cafe` | Café menu (cold drinks, hot drinks, food) |
| `/admin/login`, `/admin` | Staff login and dashboard |
| `/api/reservations` | Public availability (GET) and online booking (POST: creates a `pending` reservation and texts a code) |
| `/api/reservations/verify` | Checks the SMS code: reservation becomes `confirmed` (or `expired`) and management is texted |
| `/api/reservations/resend` | Sends a new SMS code for a still-pending reservation |
| `/api/gamenet` | Public: all active content of the `/gamenet` page in one JSON |
| `/api/gamenet/videos/[id]/view` | Public: counts one play of a video |
| `/api/gamenet/events/[id]/register` (+ `/verify`, `/resend`) | Public: register for a tournament with SMS verification |
| `/api/admin/gamenet/[resource]` ... | Admin-only content management: slider, news, games, events, videos, café menu (see "Gamenet content" below) |
| `/api/daypass` | Public: daypass packages with availability for a date (GET); buy a daypass (POST) |
| `/api/payments/start`, `/api/payments/callback` | Start a payment / the gateway returns here |
| `/api/admin/daypass-packages` ..., `/api/admin/reservations/[id]/payment` | Admin: packages; record a payment / refund |
| `/api/admin/tiers` ... | Admin-only: device kinds, prices, number of devices (see "Tiers and prices") |
| `/api/admin/media` ..., `/api/media/[file]` | Admin uploads of images/videos; public serving of uploaded files |
| `/api/admin/*` | Staff-only API (session required on every call) |

Stack: Next.js 14 App Router, React 18, TypeScript, plain CSS, GSAP, optional `@google/model-viewer`,
PostgreSQL (`pg`) for all data.

## Quick start

Requires **Node.js 22.18+** (the app itself runs on any Node 18+ that Next 14 supports; the `test`
and `migrate` scripts use Node's built-in TypeScript support).

```bash
npm install
cp .env.example .env.local      # then edit it (DATABASE_URL is required)
npm run migrate                 # creates the tables (idempotent)
npm run seed:gamenet            # optional: starter content for /gamenet (only fills empty blocks)
npm run dev                     # http://localhost:3000
```

Development logins when no accounts are configured: `admin / admin123` and `manager / manager123`
(disabled when `NODE_ENV=production`). Without Melipayamak credentials the dev server runs SMS in a safe
fallback mode (codes and notifications are printed to the server log, nothing is sent).

## Zombie Arena (`/games/zombie-survival`)

A first-person 3D zombie survival game (three.js via `@react-three/fiber`), linked from the navbar as
«زامبی کشی». Code lives in `features/zombie-survival/` (pure game logic is separate from rendering:
`engine/` and `storage/` have no React or three.js and are covered by `tests/zombie-arena.test.ts`).
Nothing about the game is stored on the server or in the database: settings and best runs are kept
in the player's browser (`localStorage`, key `zombie-arena:save:v1`) only. Status: phase 8, feature complete (arena, first-person camera, desktop and touch controls, weapon with shooting/reloading/hit
feedback/synthesized sound, three zombie types with chase AI, waves, player health, game over, and the Cafe shop
between waves with 12 food/drink upgrades); see `features/zombie-survival/TESTING.md` for the test checklist and tuning guide. Shop items, prices and effects are data in
`engine/ShopConfig.ts` (stacking limits: `STAT_LIMITS`). Touch controls (floating joystick, swipe-to-look,
fire/reload/pause buttons, optional weak aim assist, rotate-your-phone screen) live in `ui/MobileControls.tsx`,
`engine/TouchControls.ts` and `engine/AimAssist.ts`; their numbers are `TOUCH` and `AIM_ASSIST` in `GameConfig.ts`.
Phones default to the low graphics preset (no shadows, fewer zombies at once). Zombies use 3D models on the Medium/High presets (Low keeps a built-in simple zombie): see `ZOMBIE_MODELS` in `engine/ZombieConfig.ts` and `public/models/zombie-arena/zombies/CREDITS.txt` (one model's author/licence is still unknown). Three of the four zombie models arrived without animation: `tools/rig-zombies/` gave them a skeleton and Walk/Attack clips (see its README). The rifle model is "3d lowpoly gun" by
sadafazmat600 (CC BY 4.0, credited in the game menu and in `public/models/zombie-arena/CREDITS.txt`). Tuning lives in
`features/zombie-survival/engine/GameConfig.ts` (`WEAPON`, `PLAYER`, `ARENA`, `LIGHTING`, `TOUCH`), `ZombieConfig.ts`.
After pulling this version run `npm install` (adds `three`, `@react-three/fiber`, `@types/three`).

## Booking flow (online, no payment)

1. Customer picks tier, date, time and **how many** seats/consoles (count-based; individual seat
   numbers are not stored), fills in name and mobile number and submits the form.
2. The server creates a **`pending`** reservation (capacity and the 4-digit booking code are held)
   and texts a 6-digit code to the mobile number (Melipayamak).
3. The customer enters the code (`/api/reservations/verify`):
   - **right code** → the reservation becomes **`confirmed`**. The customer is shown the booking code
     and told that the cafe will phone within a few hours (keep the code to receive the system).
     **Management (manager + admin) is texted** the reservation details so they can call the customer.
   - **5 wrong codes**, or no verification within `VERIFY_HOLD_MINUTES` (default 5) → the reservation
     becomes **`expired`** and releases its capacity and code.
4. A customer whose code did not arrive or expired can ask for a new one (`/api/reservations/resend`)
   while the reservation is still pending.

Submitting the same booking again while it is still pending reuses that reservation (new code, no
second row). If the SMS cannot be sent the pending reservation is expired immediately. All state
changes ride the transition map in `lib/domain/status.ts`. The price is shown for information; there
is no online payment, the amount is settled at the venue.

## Reservation rules (enforced on the server)

- Price = hourly price × seat count × hours, using the price of the tier (kind of device) at booking time.
  The server recomputes it; a stale or tampered client total is rejected, never stored.
- Tiers (device kinds), their price per hour, number of devices and specs are managed by the admin in the
  dashboard (see "Tiers and prices" below). Capacity = the tier's number of devices; a booking may cover several.
- `pending` (until its verification deadline), `confirmed` and `checked_in` hold capacity; `cancelled`, `no_show`, `completed` and
  `expired` release it. Overlap is checked per hour against the tier capacity.
- Past dates/hours are rejected using the **business timezone**, not the visitor's or server's clock.
- Each booking gets a 4-digit serial (`0000` to `9999`), unique among active bookings. If all 10,000
  are active the booking is refused with HTTP 503.
- Abuse controls: honeypot field, max 3 active online bookings per phone, per-IP and global rate
  limits, max 5 SMS per phone per 10 minutes, `Idempotency-Key` to absorb double submits, same-origin check,
  JSON-only bodies.

## Phone verification (SMS code)

- The code comes from **Melipayamak's OTP service** (`POST console.melipayamak.com/api/send/otp/<key>`
  with `{ "to": "09…" }`): the provider generates the code, texts it with the wording set in the
  panel and returns it in the response. We keep only its **hash** (HMAC-SHA256 with `AUTH_SECRET`,
  bound to the phone number), never the code itself. Code length is decided by the provider.
  With `MELIPAYAMAK_OTP_SERVICE=false` the app generates a 6-digit code and sends it as plain SMS.
- Management notifications are always plain SMS (`POST …/api/send/simple/<key>` with
  `{ from, to, text }`) from `MELIPAYAMAK_FROM`, sent to every number in `MANAGEMENT_NOTIFY_PHONE`
  (comma-separated).
- Limits: code TTL 2 minutes (`OTP_TTL_MINUTES`, checked by us), max 5 wrong attempts per reservation
  (then it is expired), max 5 SMS per phone per 10 minutes (create + resend).
- The reservation is found by **booking code + phone number**, so a code can only confirm the
  reservation made with that number. Online phone numbers are stored as `09xxxxxxxxx`.

## Staff accounts and security

Roles: **manager** (view, add phone reservations, edit, change status) and **admin** (also permanent
delete). Phone bookings made by staff skip SMS verification and are created directly as `confirmed`/`checked_in`.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # AUTH_SECRET
npm run hash-password -- "a long passphrase"                               # ADMIN_PASSWORD_HASH
```

- Sessions: signed, HttpOnly, SameSite=Lax cookies (`__Host-` prefix + Secure in production), 12 h.
  Changing a password or rotating `AUTH_SECRET` invalidates existing sessions and OTP codes.
- Every `/api/admin/*` handler and the `/admin` page check the session on the server.
- Login lockout is per **username** (8 failures / 15 min) plus per IP when `TRUST_PROXY=true`.
- `X-Forwarded-For` is ignored unless `TRUST_PROXY=true`; only enable that behind a proxy you control.
- Responses for staff pages/APIs are `no-store`. Security headers are set in `next.config.js`.
- Logs never include passwords, tokens, names or phone numbers.

## Gamenet content (admin-managed)

Everything on `/gamenet` lives in PostgreSQL and is edited through the admin API (the dashboard UI calls it).
Five blocks, each a table `gamenet_*` described by one definition in `lib/gamenet/resources.ts`
(table, columns, validation rules): the storage layer, validator, routes and tests all read from it.

| `[resource]` | Content | Order | Notes |
| --- | --- | --- | --- |
| `slides` | Hero slider (badge, title, text, button, poster image) | manual | button text and link go together |
| `news` | News and announcements | newest `publishedAt` first | `color` is a token, not CSS classes |
| `games` | Games showcase (title, genre, text, image) | manual | |
| `events` | Tournaments/events (status, prize in toman, capacity, start time, button) | by `startAt` | `finished` events are hidden publicly; `capacityFilled` is set by the admin |
| `videos` | Video gallery | manual | paste an Aparat/YouTube link, an `<iframe>` code or an https `.mp4`; the server derives `provider` + `embedUrl` |

Admin API (admin role only, same session cookie and same-origin rule as the reservation API):

```
GET    /api/admin/gamenet/[resource]            all items, including hidden ones
POST   /api/admin/gamenet/[resource]            create (400 + { field, error } on invalid input)
GET    /api/admin/gamenet/[resource]/[id]
PATCH  /api/admin/gamenet/[resource]/[id]       partial update, e.g. { "isActive": false } to hide
DELETE /api/admin/gamenet/[resource]/[id]
PUT    /api/admin/gamenet/[resource]/reorder    { "ids": [...] } all ids in the new order (slides, games, videos)
```

Public read: `GET /api/gamenet` or, in a server component, `getGamenetContent()` / `getGamenetContentSafe()`
from `lib/gamenet/content.ts` (types in `lib/gamenet/types.ts`). Only active items are returned and internal
fields are left out. Admin writes call `revalidatePath("/gamenet")`.

The `/gamenet` page (`app/(public)/gamenet/page.tsx`) reads the content on every request with
`getGamenetContentSafe()` and passes it to the section components. The admin dashboard (`/admin`, admin role) has a
"محتوای صفحه گیم‌نت" tab (`components/admin/ContentManager.tsx`) with one tab per block: add, edit, hide/show,
delete and reorder; its forms are generated from `lib/gamenet/resources.ts`.

Rules worth knowing:

- Links and images must be `https://...` or a site path like `/images/a.jpg` (links may also be `#anchor`).
  `javascript:`, `data:`, `http:` and `//host` are rejected. Videos accept only Aparat, YouTube and direct video files.
- Slider/games images with an `https://` address are shown without Next's image optimizer (`unoptimized`), so no
  `images.remotePatterns` setup is needed; local `/images/...` paths are optimized as usual.
- `views` (videos) is a real counter raised by `POST /api/gamenet/videos/[id]/view`; clients cannot set it.
- `npm run seed:gamenet` fills EMPTY blocks with starter items (the old hard-coded samples); blocks that already
  have items are never touched.
- To let managers edit content too, remove `{ admin: true }` from the `guard()` calls in `app/api/admin/gamenet/`.

### Registering for tournaments / events

Each event has a **registration type** (set by the admin):

- `site` (default): the card's button opens a dialog (name, phone, optional team). The visitor gets an SMS code and
  confirms it, exactly like a PC reservation (no payment).
- `link`: the button just opens `buttonLink` (e.g. an external form); nothing is stored here.

Flow and rules (`lib/gamenet/registration.ts`, storage in `lib/storage/eventRegistrations.ts`):

```
POST /api/gamenet/events/[id]/register          { name, phone, teamName? } → pending registration + SMS code
POST /api/gamenet/events/[id]/register/verify   { phone, registrationId, code } → confirmed (management is texted)
POST /api/gamenet/events/[id]/register/resend   { phone, registrationId } → a new code
GET  /api/admin/gamenet/events/[id]/registrations            who registered (admin only)
PATCH /api/admin/gamenet/events/[id]/registrations/[rid]     { "status": "cancelled" } frees the place
```

- A pending registration holds a place for `VERIFY_HOLD_MINUTES`; wrong codes (`OTP.maxAttempts`) or a missed deadline
  release it. One active registration per phone per event.
- Places taken = `capacityFilled` (typed by the admin for walk-in/phone sign-ups) + confirmed + live pending
  registrations. Registering is atomic per event (the event row is locked), so the last place goes to exactly one person.
- Visitors can register only while the event is active, `open`/`almost_full`, in the future and not full. The status
  shown on the page is corrected automatically (full when places run out, closed once the start time has passed).
- The SMS limit per phone (5 per 10 minutes) is shared with the reservation flow. In the dashboard, an event row has a
  "ثبت‌نام‌ها" button listing the registrations with a cancel button.

## Fonts

Fonts are self-hosted in `app/fonts` (SIL Open Font License; license files included) and loaded with `next/font/local`
in `app/layout.tsx`: **Vazirmatn** (one variable file, Persian + Latin, weights 100–900) and **Galada** (English display
headings). Nothing is fetched from Google, so they work on any network. Tailwind's `font-sans`, `font-mono` and
`font-display` utilities are mapped to them in `app/globals.css` (`@theme inline`), and `max-w-8xl` is defined there
(96rem). To change a font, replace the file in `app/fonts` and its `localFont({ src })` entry.

## Daypass (fixed-price package) and online payment

A **daypass** is a package the admin defines in the dashboard tab **Daypass**: a name, a fixed hours window (e.g. 14 to
19), the device types it includes (e.g. PC + PS5) and **one fixed price** (not multiplied by hours or devices).

- The customer opens «خرید daypass» on `/reserve`, picks a **date** (default: today) and a package. The server checks at
  that moment that the WHOLE window is free on EVERY included device type; only then the package can be bought.
- A purchase holds **one device of each included type** for the window (it is stored as ONE reservation with
  `kind = 'daypass'` and `daypass_tiers`; capacity counting treats it as occupying each of those tiers, so it shares
  capacity correctly with hourly bookings).
- Flow: `POST /api/daypass` (pending, SMS code) → `POST /api/reservations/verify` (status `awaiting_payment`, devices held for
  `PAYMENT_HOLD_MINUTES`) → `POST /api/payments/start` → the gateway → `GET /api/payments/callback` (verified with the
  gateway, settled ONCE, booking `confirmed`, customer + management SMS) → `/reserve/payment/<id>` shows the result.
  An unpaid booking expires and frees its devices; a payment that arrives late revives the booking if the devices are
  still free, otherwise the booking is flagged **refund_needed** for staff.
- Staff (dashboard): «ثبت daypass تلفنی» (paid = confirmed at once, unpaid = `awaiting_payment`), «ثبت پرداخت» (confirms),
  «ثبت بازپرداخت» (admin only: cancels and notes the refund). A daypass cannot be confirmed by a bare status change.
- Prices come only from the package; the browser's total is only compared (a stale total gets `PRICE_CHANGED`).

### Payment providers (`PAYMENT_PROVIDER`, see `.env.example`)

| Provider | What it does |
| --- | --- |
| `manual` (default) | No gateway. The customer is told how to pay (`PAYMENT_MANUAL_INSTRUCTIONS`), staff press «ثبت پرداخت». The hold is 180 minutes. |
| `fake` | A stand-in gateway page at `/pay/fake/<id>` for development and tests. Refused in production unless `PAYMENT_ALLOW_FAKE=true`. |
| `zarinpal` | Zarinpal API v4 (`lib/payments/gateways.ts`). Needs `ZARINPAL_MERCHANT_ID` (the venue owner's account) and `SITE_URL`. **Written from the public documentation and not tested against the live service: test it with the gateway's sandbox or a small real payment first.** |

To use another gateway, add one adapter object (`start()` and `verify()`) in `lib/payments/gateways.ts` and register it in
`lib/payments/index.ts`; nothing else changes. Amounts are in toman everywhere (the Zarinpal adapter sends rials).

## Tiers and prices (admin-managed)

The kinds of bookable devices ("tiers": gaming PC, PlayStation 5, ...) live in the `system_tiers` table and are
edited in the dashboard tab **سیستم‌ها و قیمت‌ها** (admin only): Persian/English name, kind (PC or console),
price per hour, number of devices, specs (free rows such as «کارت گرافیک: RTX 5060»), colour scheme and
whether it can be booked. The reserve page, the booking API, the dashboard and the About page all read them.

- Defaults (`DEFAULT_TIERS` in `lib/config.ts`): ONE merged PC tier (`pc`: Intel Core, RTX 5060, 10 devices,
  140,000/hour) and `ps5`. `npm run migrate` inserts missing defaults and **never overwrites your edits**; it also
  merges the old `standard` and `pro` tiers into `pc` once (their reservations move to `pc` and keep the price they
  were booked at).
- A price change only affects new bookings. A tier that has reservations cannot be deleted, only deactivated
  (it disappears from the booking page; old reservations keep showing it). One tier always stays active.
- Code reads tiers through the live registry in `lib/config.ts` (`TIERS`, `getTier`); server routes refresh it from
  the database with `refreshTiers()` (`lib/tiersGuard.ts`, cached for 10 seconds, instantly after an admin change)
  and pages hand it to the browser with `<TiersHydrator>`. The store reads capacity straight from the database.
- API (admin only): `GET/POST /api/admin/tiers`, `PATCH/DELETE /api/admin/tiers/[id]`.

## Café menu (admin-managed)

Items and prices are in the `cafe_items` table, edited in the dashboard tab **محتوای سایت → منوی کافه** (add, edit,
price, hide, delete, reorder). The three categories (cold drinks, hot drinks, food) and their page themes stay in
`lib/menu.ts`, whose `MENU` is only the default content that `npm run seed:gamenet` inserts into an empty table. The
café page reads `getMenu()` on every request; a category without items is hidden.

## Images and video clips: link or upload

Every image / video field in the dashboard offers two ways: **لینک** (paste an address) or **آپلود فایل** (pick a
file; progress bar). Uploads are stored in PostgreSQL (`media_files` + `media_chunks`) in 2 MiB chunks, so they work
on any host (including serverless platforms with a 4.5 MB body limit) and are served by `GET /api/media/<id>.<ext>`
with Range support (needed by video players) and a one-year immutable cache.

- Accepted by CONTENT (magic bytes), not file name: PNG, JPEG, WebP, GIF, AVIF images and MP4, WebM, OGG video. SVG is
  refused. Limits: 10 MB per image, 100 MB per video (`MEDIA_MAX_IMAGE_MB`, `MEDIA_MAX_VIDEO_MB`).
- Uploaded files take space in the database (a free Neon plan has 0.5 GB): keep clips short. The dashboard button
  «پاک‌سازی فایل‌های بدون استفاده» deletes unfinished uploads and files no slide/game/video refers to.
- The games carousel (`GamenetArcCarousel`) works the same way: each game can have a clip (`videoUrl`) that plays
  in the big frame when the game is selected (same player component, `components/gamenet/LoopingVideo.tsx`);
  the picture is optional.
- Slider slides play the game's **video** automatically (`videoUrl`: an upload, an https .mp4/.webm/.ogg link or a
  YouTube link): muted, looping, no player controls, and the visitor cannot pause it (clicks do not reach it, the
  context menu is off and a pause is undone). Only the visible slide plays. The poster is optional: it shows only
  until the clip starts (and for people who asked their system for reduced motion). Aparat links are not accepted for
  slides (their player cannot loop without controls); gallery videos still accept Aparat/YouTube.
- Admin API: `POST /api/admin/media` → `PUT /api/admin/media/[id]/chunks/[n]` → `POST /api/admin/media/[id]/complete`
  (the browser does this for you), `POST /api/admin/media/prune`.

## Storage: PostgreSQL (required)

All data — reservations, OTP attempts and the gamenet page content — lives in PostgreSQL (`db/schema.sql`).
`DATABASE_URL` must be set; there is no file-store fallback anymore.

```bash
npm run migrate   # applies db/schema.sql (idempotent) and syncs system_tiers from lib/config.ts
```

- `reservations` — one row per booking, count-based seats, status/source/verification deadline, partial
  unique index keeps active serials unique. Enforced invariants: total = price × count × hours;
  online bookings must have a verification deadline (column `payment_expires_at`, a leftover name), phone bookings must not.
- `otp_verifications` — hashed codes with attempt counters and consume-once semantics.
- `daypass_packages`, `payments` — daypass packages and their payments (reservations got the columns `kind`, `package_id`, `package_name`, `daypass_tiers`, `payment_status` and the status `awaiting_payment`);
- `gamenet_slides`, `gamenet_news`, `gamenet_games`, `gamenet_events`, `gamenet_videos` — the `/gamenet` page content
  (see "Gamenet content"); `gamenet_event_registrations` — tournament registrations; `cafe_items` — café menu;
  `media_files` + `media_chunks` — uploaded images/videos; `system_tiers` — the device kinds with prices (see above).
- Concurrency: every reservation mutation runs in one transaction guarded by a transaction-scoped
  advisory lock; capacity, per-phone limits, duplicates and serial allocation are all checked inside
  it. Expired `pending` rows and finished bookings are swept lazily by the same operations using the
  business clock.
- Rate limits and the idempotency cache remain per process (in memory).

## Where to edit things

| What | File |
| --- | --- |
| Tiers, prices, capacities, specs, themes, opening hours, timezone | `lib/config.ts` (+ `NEXT_PUBLIC_*` env vars) |
| SMS code / verification knobs (TTL, hold time, attempts) | `lib/config.ts` (`OTP`, `VERIFY`) |
| About page cards | `lib/aboutItems.ts`; images live in `public/images/about/` |
| Café menu | `lib/menu.ts` (prices are integer toman) |
| Address / phone / Instagram / map | `lib/siteContent.ts` (empty fields are hidden) |
| Pricing formula | `lib/pricing.ts` (used by browser and server) |
| Allowed status changes | `lib/domain/status.ts` |
| Gamenet page blocks: fields, limits, validation | `lib/gamenet/resources.ts` (+ `db/schema.sql` for the tables) |
| Starter content for `/gamenet` | `lib/gamenet/seedData.ts` (`npm run seed:gamenet`) |
| Database schema | `db/schema.sql` (apply with `npm run migrate`) |

**Placeholders to confirm with the owner:** business timezone (default `Asia/Tehran`), bookable
hours (10:00 to 24:00), maximum booking length (5 h), online booking window (14 days), PS5 console
count/price, verification hold time (5 min).

## Tests and checks

```bash
TEST_DATABASE_URL="postgres://..." npm test   # needs a scratch Postgres database (see below)
npm run typecheck                             # tsc
npm run check:imports                         # every relative / "@/" import resolves
npm run build                                 # production build (needs network for Google Fonts)
```

The tests hit a **real PostgreSQL database** given by `TEST_DATABASE_URL` (it refuses to run if that
equals `DATABASE_URL`), re-creating the schema and truncating between tests. They call the real
route handlers with `Request` objects; the SMS client is an injected fake. They do not
render React components or drive a browser.

## Deployment checklist

1. Any Node 22 host (or Vercel — Postgres means serverless is fine now), HTTPS, process manager.
2. `npm run migrate` once (and after schema changes; this release adds the five `gamenet_*` tables), then
   optionally `npm run seed:gamenet`. It also checks that the tables really have the
   expected columns; if the database already held tables from an older version it stops with the
   list of missing columns and the fix (drop the old tables when they hold nothing you need).
3. Set env: `DATABASE_URL`, `AUTH_SECRET`, staff credentials,
   `MELIPAYAMAK_API_KEY`, `MELIPAYAMAK_FROM`, `MANAGEMENT_NOTIFY_PHONE` (manager and admin numbers, comma-separated). `TRUST_PROXY=true` only behind your proxy.
4. Change all default passwords. Fill in `lib/siteContent.ts`. Rotate any credential that was ever
   committed to git.

## Known limitations

- There is no online payment; the amount is settled at the venue. An old `payments` table from an earlier version, if present, is unused and can be dropped (`DROP TABLE IF EXISTS payments;`).
- Unverified reservations hold capacity for up to `VERIFY_HOLD_MINUTES`; anyone can start one with any mobile number, so the per-phone, per-IP and global limits matter.
- SMS delivery is best-effort; management notifications are logged when SMS is not configured.
- Staff accounts come from environment variables (two shared logins); no per-person accounts or
  audit log.
- Jalali dates come from the platform's ICU data (Intl); the date picker offers the next 14 days.
- The 3D model is an optional `.glb` (`public/models/README.md`); the built-in SVG is shown otherwise.

## 3D model

No model asset is bundled or license-verified, so the built-in SVG PC case illustration is shown.
See `public/models/README.md` to plug in a `.glb` via `NEXT_PUBLIC_PC_MODEL_URL`.

## About page (curved card carousel)

`/about` shows the items of `lib/aboutItems.ts` as cards on a circular arc (geometry in `lib/arc.ts`,
motion in `components/about/useArcCarousel.ts`, layout in `components/about/AboutShowcase.tsx`).
Drag or flick, click a side card, use the arrows, the arrow keys, Home/End or a horizontal trackpad
swipe. The café images come from your own photos in `public/images`; `scripts/make-about-images.cjs`
redraws the illustrations and resizes the café photos (it needs `sharp`).
