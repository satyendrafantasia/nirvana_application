-- nirvana:rollback-compatible
-- What each spa's own website says (services and prices, memberships, packages, offers, contact
-- details, hours), read by the website reader and shown on the spa page.
-- Additive only: the previous release never reads these tables.

CREATE TABLE spa_website_info (
  spa_id bigint NOT NULL,
  website_url varchar(1000) NOT NULL,
  -- PENDING = to read (again); DONE = read and shown; NO_INFO = nothing useful on the site;
  -- MISMATCH = the site is another business's; FAILED = gave up after repeated errors.
  status varchar(20) NOT NULL DEFAULT 'PENDING',
  attempts int NOT NULL DEFAULT 0,
  -- The extracted details (JSON), shown on the spa page while status is DONE.
  info_json longtext DEFAULT NULL,
  -- The pages read, in order.
  pages_json text DEFAULT NULL,
  -- direct, or scrape.do when the site refused a plain request.
  fetched_via varchar(20) DEFAULT NULL,
  model varchar(60) DEFAULT NULL,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  fetched_at datetime(6) DEFAULT NULL,
  last_error varchar(500) DEFAULT NULL,
  updated_at datetime(6) NOT NULL,
  PRIMARY KEY (spa_id),
  KEY idx_spa_website_info_status (status)
);

-- Whether the website reader runs (an admin's switch, or the schedule).
CREATE TABLE spa_website_job (
  id tinyint NOT NULL,
  running tinyint(1) NOT NULL DEFAULT 0,
  stopped_reason varchar(500) DEFAULT NULL,
  started_at datetime(6) DEFAULT NULL,
  updated_at datetime(6) NOT NULL,
  PRIMARY KEY (id)
);
INSERT INTO spa_website_job (id, running, updated_at) VALUES (1, 0, UTC_TIMESTAMP(6));
