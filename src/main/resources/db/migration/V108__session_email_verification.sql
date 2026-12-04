-- nirvana:rollback-compatible
ALTER TABLE refresh_token
    ADD COLUMN verified_link_email VARCHAR(320) NULL,
    ADD COLUMN link_verified_at DATETIME(6) NULL;
