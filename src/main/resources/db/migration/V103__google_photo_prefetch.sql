-- nirvana:rollback-compatible
-- Spa photo URLs collected ahead of time through scrape.do, so the photo carousel is served from
-- our own tables; Google Places is asked only for spas with no stored photos.
-- Additive only: the previous release never reads these columns or tables.

-- Where the photo collection for each spa stands. NULL = never tried; PENDING = to try again;
-- DONE = every photo scrape.do had was stored; FAILED = gave up; NOT_FOUND = Google has no such listing.
ALTER TABLE spa_google_profile
    ADD COLUMN photos_status varchar(20) DEFAULT NULL,
    ADD COLUMN photo_attempts int NOT NULL DEFAULT 0,
    ADD COLUMN photos_fetched_at datetime(6) DEFAULT NULL;
CREATE INDEX idx_spa_google_profile_photos ON spa_google_profile (photos_status);

-- Whether the photo collection runs (an admin's switch, or the schedule).
CREATE TABLE google_photo_prefetch_job (
  id tinyint NOT NULL,
  running tinyint(1) NOT NULL DEFAULT 0,
  stopped_reason varchar(500) DEFAULT NULL,
  started_at datetime(6) DEFAULT NULL,
  updated_at datetime(6) NOT NULL,
  PRIMARY KEY (id)
);
INSERT INTO google_photo_prefetch_job (id, running, updated_at) VALUES (1, 0, UTC_TIMESTAMP(6));

-- Carousel requests per day by where they were answered from (stored = our tables, google = Google
-- Places, billed), to measure what the stored photos save.
CREATE TABLE google_photo_serving_daily (
  day date NOT NULL,
  -- list: the photo list for a spa; image: one photo.
  kind varchar(10) NOT NULL,
  -- stored or google
  source varchar(10) NOT NULL,
  requests bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, source)
);
