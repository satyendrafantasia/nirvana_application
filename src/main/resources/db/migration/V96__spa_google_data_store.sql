-- Google Maps data for listed spas, collected through scrape.do and kept here, so a spa page
-- shows reviews, hours and amenities without calling Google Places for every visitor.

-- One row per spa: the listing's details as last collected, and where collection stands.
CREATE TABLE spa_google_profile (
  spa_id bigint NOT NULL,
  google_place_id varchar(255) DEFAULT NULL,
  google_data_id varchar(64) DEFAULT NULL,
  google_cid varchar(25) DEFAULT NULL,
  rating decimal(2,1) DEFAULT NULL,
  review_count int DEFAULT NULL,
  types_json text DEFAULT NULL,
  hours_json text DEFAULT NULL,
  amenities_json text DEFAULT NULL,
  rating_summary_json text DEFAULT NULL,
  topics_json text DEFAULT NULL,
  images_json mediumtext DEFAULT NULL,
  phone varchar(32) DEFAULT NULL,
  website varchar(1000) DEFAULT NULL,
  plus_code varchar(100) DEFAULT NULL,
  -- PENDING, DONE, FAILED (gave up after a few tries), NOT_FOUND (Google has no such listing)
  status varchar(20) NOT NULL DEFAULT 'PENDING',
  attempts int NOT NULL DEFAULT 0,
  last_error varchar(500) DEFAULT NULL,
  details_fetched_at datetime(6) DEFAULT NULL,
  reviews_fetched_at datetime(6) DEFAULT NULL,
  updated_at datetime(6) NOT NULL,
  PRIMARY KEY (spa_id),
  KEY idx_spa_google_profile_status (status),
  CONSTRAINT fk_spa_google_profile_spa FOREIGN KEY (spa_id) REFERENCES spa (id) ON DELETE CASCADE
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Google reviews of a listed spa, newest first as collected.
CREATE TABLE spa_google_review (
  id bigint NOT NULL AUTO_INCREMENT,
  spa_id bigint NOT NULL,
  review_id varchar(255) NOT NULL,
  rating tinyint DEFAULT NULL,
  text_body text DEFAULT NULL,
  published_at datetime(6) DEFAULT NULL,
  relative_date varchar(50) DEFAULT NULL,
  author_name varchar(255) DEFAULT NULL,
  author_url varchar(500) DEFAULT NULL,
  author_photo_url varchar(1000) DEFAULT NULL,
  author_review_count int DEFAULT NULL,
  author_local_guide tinyint(1) NOT NULL DEFAULT 0,
  likes int DEFAULT NULL,
  images_json text DEFAULT NULL,
  owner_reply text DEFAULT NULL,
  owner_reply_at datetime(6) DEFAULT NULL,
  review_url varchar(1000) DEFAULT NULL,
  fetched_at datetime(6) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_spa_google_review (spa_id, review_id),
  KEY idx_spa_google_review_newest (spa_id, published_at),
  CONSTRAINT fk_spa_google_review_spa FOREIGN KEY (spa_id) REFERENCES spa (id) ON DELETE CASCADE
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One Google Maps search page to fetch for new spa leads: a keyword around a point in a city.
-- Kept so no page is paid for twice and the work can resume after a restart.
CREATE TABLE lead_harvest_page (
  id bigint NOT NULL AUTO_INCREMENT,
  city varchar(100) NOT NULL,
  keyword varchar(100) NOT NULL,
  latitude decimal(9,6) NOT NULL,
  longitude decimal(9,6) NOT NULL,
  page_start int NOT NULL DEFAULT 0,
  -- PENDING, DONE, FAILED
  status varchar(20) NOT NULL DEFAULT 'PENDING',
  attempts int NOT NULL DEFAULT 0,
  results int DEFAULT NULL,
  spa_results int DEFAULT NULL,
  leads_created int DEFAULT NULL,
  last_error varchar(500) DEFAULT NULL,
  fetched_at datetime(6) DEFAULT NULL,
  created_at datetime(6) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_lead_harvest_page (city, keyword, latitude, longitude, page_start),
  KEY idx_lead_harvest_status (status, id)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Whether the collector runs, and the credit level at which it stops by itself.
CREATE TABLE google_data_job (
  id tinyint NOT NULL,
  running tinyint(1) NOT NULL DEFAULT 0,
  credit_floor int NOT NULL DEFAULT 10000,
  last_credits int DEFAULT NULL,
  stopped_reason varchar(500) DEFAULT NULL,
  updated_at datetime(6) NOT NULL,
  PRIMARY KEY (id)
);
INSERT INTO google_data_job (id, running, credit_floor, updated_at) VALUES (1, 0, 10000, UTC_TIMESTAMP(6));
