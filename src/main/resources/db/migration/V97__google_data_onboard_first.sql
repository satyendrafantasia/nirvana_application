-- The collector now finds new spas first and can list them straight away; reviews and details follow.
ALTER TABLE google_data_job ADD COLUMN auto_onboard tinyint(1) NOT NULL DEFAULT 1;
ALTER TABLE lead_harvest_page ADD COLUMN spas_onboarded int DEFAULT NULL;
