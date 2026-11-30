-- Admins can import one city (or any place) at a time: its search pages go ahead of the rest.

-- 0 = the all-cities run; otherwise the order cities were asked for (lower goes first).
ALTER TABLE lead_harvest_page ADD COLUMN priority int NOT NULL DEFAULT 0;
-- Map zoom for the search; smaller areas search closer in. NULL = the standard 14.
ALTER TABLE lead_harvest_page ADD COLUMN zoom tinyint DEFAULT NULL;
CREATE INDEX idx_lead_harvest_queue ON lead_harvest_page (status, priority, page_start, id);

-- ALL: every city, then every listed spa's details. SELECTED: only the cities asked for.
ALTER TABLE google_data_job ADD COLUMN scope varchar(20) NOT NULL DEFAULT 'ALL';

-- Each city or place an admin imported: where it is and how finely it is divided.
CREATE TABLE lead_harvest_city (
  name varchar(100) NOT NULL,
  latitude decimal(9,6) NOT NULL,
  longitude decimal(9,6) NOT NULL,
  radius_km decimal(5,1) NOT NULL,
  area_km decimal(3,1) NOT NULL,
  priority int NOT NULL,
  -- 1 while the spas there still need their Google details and reviews collected.
  details tinyint(1) NOT NULL DEFAULT 1,
  requested_at datetime(6) NOT NULL,
  PRIMARY KEY (name)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
