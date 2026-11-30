-- Legacy workers recorded the default Maps zoom as NULL. Keep their existing rows and progress.
ALTER TABLE lead_harvest_page
    ADD COLUMN effective_zoom TINYINT GENERATED ALWAYS AS (COALESCE(zoom, 14)) STORED,
    DROP INDEX uk_lead_harvest_page,
    ADD UNIQUE KEY uk_lead_harvest_page (city, keyword, latitude, longitude, page_start, effective_zoom);
