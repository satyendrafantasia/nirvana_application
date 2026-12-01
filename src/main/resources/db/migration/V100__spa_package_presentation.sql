-- What a guest sees on a plan card: a short tagline, the owner's own tier pill (e.g. "Best value"),
-- one highlighted plan per spa, and an ordered list of what the plan includes.
ALTER TABLE spa_packages ADD COLUMN tagline VARCHAR(120), ADD COLUMN tier_label VARCHAR(24),
    ADD COLUMN highlighted BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE spa_package_inclusion (
    package_id BIGINT NOT NULL, position INT NOT NULL, inclusion VARCHAR(120) NOT NULL,
    PRIMARY KEY(package_id,position), FOREIGN KEY(package_id) REFERENCES spa_packages(id) ON DELETE CASCADE
);
