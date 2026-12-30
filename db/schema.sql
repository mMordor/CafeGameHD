
-- =====================================================
-- GAMEZONE DATABASE SCHEMA
-- Applied by `npm run migrate` (idempotent: every statement is IF NOT EXISTS).
-- Prices are stored in toman. There is NO online payment: an online reservation starts
-- "pending", becomes "confirmed" after the customer verifies the phone number by SMS code,
-- and becomes "expired" otherwise.
-- =====================================================


-- 1. SYSTEM TIERS
-- System categories, capacity and current pricing.

CREATE TABLE IF NOT EXISTS system_tiers (
  id                     TEXT PRIMARY KEY,
  name                   TEXT NOT NULL,
  capacity               SMALLINT NOT NULL CHECK (capacity >= 0),
  price_per_seat_hour    BIGINT NOT NULL CHECK (price_per_seat_hour >= 0),
  is_active              BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Managed by the admin in the dashboard (name = the Persian name; capacity = number of devices):
  kind                   TEXT NOT NULL DEFAULT 'pc' CHECK (kind IN ('pc','console')),
  name_en                TEXT NOT NULL DEFAULT '',
  unit_fa                TEXT NOT NULL DEFAULT 'سیستم',
  unit_plural_fa         TEXT NOT NULL DEFAULT 'سیستم‌ها',
  description            TEXT NOT NULL DEFAULT '',
  specs                  JSONB NOT NULL DEFAULT '[]',
  theme_preset           TEXT NOT NULL DEFAULT 'neon',
  sort_order             INTEGER NOT NULL DEFAULT 0
);

-- Databases created before tiers were managed in the dashboard: add the columns (no-ops for new ones).
ALTER TABLE system_tiers ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'pc' CHECK (kind IN ('pc','console'));
ALTER TABLE system_tiers ADD COLUMN IF NOT EXISTS name_en TEXT NOT NULL DEFAULT '';
ALTER TABLE system_tiers ADD COLUMN IF NOT EXISTS unit_fa TEXT NOT NULL DEFAULT 'سیستم';
ALTER TABLE system_tiers ADD COLUMN IF NOT EXISTS unit_plural_fa TEXT NOT NULL DEFAULT 'سیستم‌ها';
ALTER TABLE system_tiers ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
ALTER TABLE system_tiers ADD COLUMN IF NOT EXISTS specs JSONB NOT NULL DEFAULT '[]';
ALTER TABLE system_tiers ADD COLUMN IF NOT EXISTS theme_preset TEXT NOT NULL DEFAULT 'neon';
ALTER TABLE system_tiers ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;



-- 2. RESERVATIONS
-- One reservation can contain multiple seats.
-- Individual seat numbers are NOT stored.

-- DAYPASS PACKAGES (managed by the admin in the dashboard)
-- A package has ONE fixed price (toman) and a fixed hours window (start_hour .. end_hour, end exclusive); a booking
-- holds one device of EACH tier in tier_ids for that window. Tier ids are checked by the application.

CREATE TABLE IF NOT EXISTS daypass_packages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  start_hour  SMALLINT NOT NULL CHECK (start_hour BETWEEN 0 AND 23),
  end_hour    SMALLINT NOT NULL CHECK (end_hour BETWEEN 1 AND 24),
  price       BIGINT NOT NULL CHECK (price > 0),
  tier_ids    TEXT[] NOT NULL CHECK (cardinality(tier_ids) >= 1),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ,
  CHECK (end_hour > start_hour)
);


CREATE TABLE IF NOT EXISTS reservations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  serial            CHAR(4) NOT NULL CHECK (serial ~ '^[0-9]{4}$'),

-- True while the reservation serial is in use.
-- Pending, confirmed and checked_in reservations may hold a serial.
-- The application clears it when the reservation expires, is cancelled,
-- or its booking period ends.
  serial_active     BOOLEAN NOT NULL DEFAULT TRUE,

  tier              TEXT NOT NULL REFERENCES system_tiers(id),

  date              DATE NOT NULL,

  start_hour        SMALLINT NOT NULL CHECK (start_hour BETWEEN 0 AND 23),

  hours             SMALLINT NOT NULL CHECK (hours >= 1 AND start_hour + hours <= 24),

  seat_count        SMALLINT NOT NULL CHECK (seat_count >= 1),

  name              TEXT NOT NULL,

  phone             TEXT NOT NULL DEFAULT '',

  note              TEXT NOT NULL DEFAULT '',

  status            TEXT NOT NULL CHECK (status IN ('pending','awaiting_payment','confirmed','checked_in','completed','no_show','cancelled','expired')),

  source            TEXT NOT NULL CHECK (source IN ('online', 'phone')),

  created_by        TEXT,

  price_per_seat_hour    BIGINT NOT NULL CHECK (price_per_seat_hour >= 0),

  total             BIGINT NOT NULL CHECK (total >= 0),

  -- Deadline for confirming the phone number of a pending ONLINE reservation (the sweep expires
  -- it afterwards). The column name is a leftover from the payment-gateway design.
  payment_expires_at TIMESTAMPTZ,

  -- Daypass bookings: a fixed-price package that holds one device of EACH tier in daypass_tiers for its
  -- window (tier = the first of them). For them price_per_seat_hour holds the package price and total = price.
  kind              TEXT NOT NULL DEFAULT 'hourly' CHECK (kind IN ('hourly','daypass')),
  package_id        UUID REFERENCES daypass_packages(id) ON DELETE SET NULL,
  package_name      TEXT NOT NULL DEFAULT '',
  daypass_tiers     TEXT[] NOT NULL DEFAULT '{}',
  payment_status    TEXT NOT NULL DEFAULT 'none' CHECK (payment_status IN ('none','pending','paid','refunded','refund_needed')),

  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  updated_at        TIMESTAMPTZ,

  CHECK (source <> 'online' OR phone <> ''),

  CHECK (
    (source = 'online' AND payment_expires_at IS NOT NULL)
    OR
    (source = 'phone' AND payment_expires_at IS NULL)
  ),
  CHECK (
    kind = 'daypass' OR total = price_per_seat_hour * seat_count * hours
  )
);


-- Reservation serial must be unique while active.
CREATE UNIQUE INDEX IF NOT EXISTS reservations_active_serial
ON reservations (serial)
WHERE serial_active;

CREATE INDEX IF NOT EXISTS reservations_date_tier
ON reservations (date, tier);

CREATE INDEX IF NOT EXISTS reservations_phone
ON reservations (phone);

-- Databases created before daypass existed: add the columns (no-ops for new ones) and replace the two table
-- checks that changed (the list of statuses and the total formula). Re-running this is safe.
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'hourly' CHECK (kind IN ('hourly','daypass'));
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS package_id UUID REFERENCES daypass_packages(id) ON DELETE SET NULL;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS package_name TEXT NOT NULL DEFAULT '';
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS daypass_tiers TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'none' CHECK (payment_status IN ('none','pending','paid','refunded','refund_needed'));

DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'reservations'::regclass AND contype = 'c' LOOP
    IF c.def LIKE '%no_show%' AND c.def NOT LIKE '%awaiting_payment%' THEN
      EXECUTE format('ALTER TABLE reservations DROP CONSTRAINT %I', c.conname);
      ALTER TABLE reservations ADD CONSTRAINT reservations_status_values
        CHECK (status IN ('pending','awaiting_payment','confirmed','checked_in','completed','no_show','cancelled','expired'));
    ELSIF c.def LIKE '%total = %' AND c.def LIKE '%price_per_seat_hour%' AND c.def NOT LIKE '%daypass%' THEN
      EXECUTE format('ALTER TABLE reservations DROP CONSTRAINT %I', c.conname);
      ALTER TABLE reservations ADD CONSTRAINT reservations_total_formula
        CHECK (kind = 'daypass' OR total = price_per_seat_hour * seat_count * hours);
    END IF;
  END LOOP;
END $$;




-- 3. OTP VERIFICATIONS
-- Never store the original OTP code. The code belongs to a phone number; the reservation is
-- looked up by (serial, phone) when the code is checked.

CREATE TABLE IF NOT EXISTS otp_verifications (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  phone                 TEXT NOT NULL,

  code_hash             TEXT NOT NULL,

  attempts              SMALLINT NOT NULL DEFAULT 0 CHECK (attempts >= 0),

  expires_at            TIMESTAMPTZ NOT NULL,

  verified_at           TIMESTAMPTZ,

  consumed_at           TIMESTAMPTZ,

  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CHECK (
    consumed_at IS NULL OR verified_at IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS otp_phone_created_at
ON otp_verifications (phone, created_at DESC);

-- =====================================================
-- GAMENET PAGE CONTENT (/gamenet), managed by the admin in the dashboard.
-- Colors are TOKENS (cyan, fuchsia, ...), not CSS classes: the front-end maps them to styles.
-- Lists with a manual order (slides, games, videos) use sort_order; news is ordered by
-- published_at and events by start_at.
-- =====================================================

-- 4. HERO SLIDER

CREATE TABLE IF NOT EXISTS gamenet_slides (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  badge         TEXT NOT NULL DEFAULT '',
  title         TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  button_text   TEXT NOT NULL DEFAULT '',
  button_link   TEXT NOT NULL DEFAULT '',
  poster_url    TEXT NOT NULL DEFAULT '',
  video_url     TEXT NOT NULL DEFAULT '',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ
);

-- Databases created before slides could play a video: add the column / relax the poster (no-ops for new ones).
ALTER TABLE gamenet_slides ADD COLUMN IF NOT EXISTS video_url TEXT NOT NULL DEFAULT '';
ALTER TABLE gamenet_slides ALTER COLUMN poster_url SET DEFAULT '';

CREATE INDEX IF NOT EXISTS gamenet_slides_order ON gamenet_slides (sort_order, created_at);


-- 5. NEWS AND ANNOUNCEMENTS

CREATE TABLE IF NOT EXISTS gamenet_news (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category      TEXT NOT NULL,
  color         TEXT NOT NULL DEFAULT 'cyan' CHECK (color IN ('cyan','fuchsia','amber','rose','emerald','violet')),
  title         TEXT NOT NULL,
  summary       TEXT NOT NULL,
  link_text     TEXT NOT NULL DEFAULT '',
  link_url      TEXT NOT NULL DEFAULT '',
  published_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS gamenet_news_published ON gamenet_news (published_at DESC);


-- 6. GAMES SHOWCASE

CREATE TABLE IF NOT EXISTS gamenet_games (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title         TEXT NOT NULL,
  category      TEXT NOT NULL,
  description   TEXT NOT NULL,
  image_url     TEXT NOT NULL DEFAULT '',
  video_url     TEXT NOT NULL DEFAULT '',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ
);

-- Databases created before games could have a video: add the column / relax the picture (no-ops for new ones).
ALTER TABLE gamenet_games ADD COLUMN IF NOT EXISTS video_url TEXT NOT NULL DEFAULT '';
ALTER TABLE gamenet_games ALTER COLUMN image_url SET DEFAULT '';

CREATE INDEX IF NOT EXISTS gamenet_games_order ON gamenet_games (sort_order, created_at);


-- 7. TOURNAMENTS AND EVENTS
-- prize_pool is in toman. Registration is counted by the admin (capacity_filled); it is not
-- connected to the PC reservation system.

CREATE TABLE IF NOT EXISTS gamenet_events (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','almost_full','full','closed','finished')),
  game_name        TEXT NOT NULL,
  title            TEXT NOT NULL,
  description      TEXT NOT NULL,
  prize_pool       BIGINT CHECK (prize_pool IS NULL OR prize_pool >= 0),
  capacity_total   INTEGER CHECK (capacity_total IS NULL OR capacity_total >= 1),
  capacity_filled  INTEGER NOT NULL DEFAULT 0 CHECK (capacity_filled >= 0),
  start_at         TIMESTAMPTZ NOT NULL,
  accent           TEXT NOT NULL DEFAULT 'cyan' CHECK (accent IN ('cyan','fuchsia','amber','rose','emerald','violet')),
  button_text      TEXT NOT NULL DEFAULT 'ثبت‌نام',
  button_link      TEXT NOT NULL DEFAULT '',
  registration     TEXT NOT NULL DEFAULT 'site' CHECK (registration IN ('site','link')),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ,
  CHECK (capacity_total IS NULL OR capacity_filled <= capacity_total)
);

CREATE INDEX IF NOT EXISTS gamenet_events_start ON gamenet_events (start_at);

-- Databases created before online registration existed: add the column (no-op for new ones).
-- registration = 'site': visitors register on the site (SMS-verified, see gamenet_event_registrations);
-- registration = 'link': the button just opens button_link.
ALTER TABLE gamenet_events ADD COLUMN IF NOT EXISTS registration TEXT NOT NULL DEFAULT 'site' CHECK (registration IN ('site','link'));


-- 8. VIDEO GALLERY
-- source_url is what the admin pasted (link or iframe code, cleaned); provider and embed_url are
-- computed by the server from it (see lib/gamenet/video.ts), so only Aparat, YouTube and direct
-- video files can ever be embedded. views is a real counter, raised by the public page.

CREATE TABLE IF NOT EXISTS gamenet_videos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title          TEXT NOT NULL,
  category       TEXT NOT NULL DEFAULT 'gamenet' CHECK (category IN ('gamenet','cafe')),
  source_url     TEXT NOT NULL,
  provider       TEXT NOT NULL CHECK (provider IN ('aparat','youtube','file')),
  embed_url      TEXT NOT NULL,
  thumbnail_url  TEXT NOT NULL DEFAULT '',
  duration       TEXT NOT NULL DEFAULT '',
  views          BIGINT NOT NULL DEFAULT 0 CHECK (views >= 0),
  sort_order     INTEGER NOT NULL DEFAULT 0,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS gamenet_videos_order ON gamenet_videos (sort_order, created_at);


-- 9. TOURNAMENT / EVENT REGISTRATIONS (visitors sign up on /gamenet)
-- Same idea as reservations: a registration is created 'pending' (it holds a place until
-- expires_at), the visitor proves the phone number with an SMS code, then it becomes 'confirmed'.
-- A pending row past expires_at no longer holds a place (it is marked 'expired' lazily).
-- Places taken = gamenet_events.capacity_filled (entered by hand for walk-ins/phone sign-ups)
--              + confirmed rows + live pending rows.

CREATE TABLE IF NOT EXISTS gamenet_event_registrations (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       UUID NOT NULL REFERENCES gamenet_events(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL,
  team_name      TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled','expired')),
  expires_at     TIMESTAMPTZ NOT NULL,
  confirmed_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ
);

-- One active (pending or confirmed) registration per phone per event.
CREATE UNIQUE INDEX IF NOT EXISTS gamenet_event_reg_active
ON gamenet_event_registrations (event_id, phone) WHERE status IN ('pending','confirmed');

CREATE INDEX IF NOT EXISTS gamenet_event_reg_event ON gamenet_event_registrations (event_id, created_at DESC);


-- 10. UPLOADED MEDIA (images and video clips uploaded from the admin dashboard)
-- Stored in PostgreSQL in 2 MiB chunks (see lib/media.ts): works on any host, and a video can be
-- served with Range requests by reading only the chunks it needs. `complete` is false while the
-- upload is in progress; unfinished uploads and files no content refers to are removed by the
-- dashboard's clean-up button.

CREATE TABLE IF NOT EXISTS media_files (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filename    TEXT NOT NULL,
  kind        TEXT CHECK (kind IN ('image','video')),
  mime        TEXT,
  size        BIGINT NOT NULL CHECK (size > 0),
  complete    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS media_chunks (
  file_id  UUID NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  idx      INTEGER NOT NULL CHECK (idx >= 0),
  data     BYTEA NOT NULL,
  PRIMARY KEY (file_id, idx)
);


-- 11. CAFÉ MENU ITEMS (managed by the admin in the dashboard)
-- Categories (cold drinks / hot drinks / food) are fixed in lib/menu.ts together with their page
-- themes; the items and their prices live here. price is in toman.

CREATE TABLE IF NOT EXISTS cafe_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category     TEXT NOT NULL CHECK (category IN ('cold','hot','food')),
  name         TEXT NOT NULL,
  price        BIGINT NOT NULL CHECK (price >= 0),
  description  TEXT NOT NULL DEFAULT '',
  sort_order   INTEGER NOT NULL DEFAULT 0,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS cafe_items_order ON cafe_items (category, sort_order, created_at);


-- 12. PAYMENTS (daypass bookings)
-- One row per payment attempt. amount is in toman. provider: fake (development), manual (the customer pays by
-- card transfer / at the venue and an admin confirms), zarinpal (online gateway), admin (recorded by staff when
-- they take a booking by phone). A payment is settled at most once (status pending -> paid is atomic).

CREATE TABLE IF NOT EXISTS payments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id  UUID NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  provider        TEXT NOT NULL CHECK (provider IN ('fake','manual','zarinpal','admin')),
  amount          BIGINT NOT NULL CHECK (amount >= 0),
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','refunded')),
  authority       TEXT NOT NULL DEFAULT '',
  ref_id          TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at         TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS payments_reservation ON payments (reservation_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS payments_authority ON payments (provider, authority) WHERE authority <> '';
