-- nirvana:rollback-compatible
ALTER TABLE therapist
    ADD COLUMN nature VARCHAR(16) NULL,
    ADD COLUMN profile_photo_key VARCHAR(255) NULL,
    ADD CONSTRAINT chk_therapist_nature CHECK (nature IN ('Professional','Cooperative'));
