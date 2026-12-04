-- nirvana:rollback-compatible
-- Adds a new table only; the previous release never reads it.
-- V105 and V106 are held by other branches, V107 is the claim invites and V108 the session email verification.
-- Messages sent from the public Contact us form. The sender's IP is kept only as a SHA-256 hash, to cap
-- how many messages one address can send in an hour.
CREATE TABLE contact_message (
    id           BIGINT AUTO_INCREMENT PRIMARY KEY,
    name         VARCHAR(120)  NOT NULL,
    email        VARCHAR(320)  NOT NULL,
    phone        VARCHAR(30)   NULL,
    -- GENERAL, PRIVACY, PARTNERSHIP, BOOKING, OTHER
    topic        VARCHAR(16)   NOT NULL,
    message      TEXT          NOT NULL,
    consent_at   DATETIME(6)   NOT NULL,
    ip_hash      CHAR(64)      CHARACTER SET ascii NOT NULL,
    user_agent   VARCHAR(255)  NULL,
    created_at   DATETIME(6)   NOT NULL,
    -- Set when the team email was accepted by the mail provider; stays NULL while email is off.
    notified_at  DATETIME(6)   NULL,
    handled_at   DATETIME(6)   NULL,
    handled_by   BIGINT        NULL,
    INDEX ix_contact_message_open (handled_at, created_at),
    INDEX ix_contact_message_ip (ip_hash, created_at)
);
