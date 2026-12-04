-- nirvana:rollback-compatible
-- Adds a new table only; the previous release never reads it.
-- V105 is held by feature/spa-website-reader and V106 by feature/web-push-notifications, so this is V107.
-- A private link that lets the real owner of a spa imported from Google Maps take it over. Only a
-- SHA-256 hash of the token is stored; the link itself goes once to the spa's listed phone.
CREATE TABLE spa_claim_invite (
    id          BIGINT AUTO_INCREMENT PRIMARY KEY,
    spa_id      BIGINT       NOT NULL,
    token_hash  CHAR(64)     CHARACTER SET ascii NOT NULL,
    phone       VARCHAR(20)  CHARACTER SET ascii NOT NULL,
    -- ADMIN (sent from the leads screen) or BOOKING_REPLY (opened from a booking SMS link)
    source      VARCHAR(16)  NOT NULL,
    -- SMS, WHATSAPP, or LINK when shown on a page instead of sent
    channel     VARCHAR(16)  NOT NULL,
    created_by  BIGINT       NULL,
    created_at  DATETIME(6)  NOT NULL,
    expires_at  DATETIME(6)  NOT NULL,
    used_at     DATETIME(6)  NULL,
    used_by     BIGINT       NULL,
    claim_id    BIGINT       NULL,
    revoked_at  DATETIME(6)  NULL,
    UNIQUE KEY ux_spa_claim_invite_token (token_hash),
    INDEX ix_spa_claim_invite_spa (spa_id, created_at),
    INDEX ix_spa_claim_invite_creator (created_by, created_at),
    CONSTRAINT fk_spa_claim_invite_spa FOREIGN KEY (spa_id) REFERENCES spa (id) ON DELETE CASCADE
);
