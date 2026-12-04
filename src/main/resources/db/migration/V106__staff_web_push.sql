-- nirvana:rollback-compatible
-- Adds a new table only; the previous release never reads it.
-- V103 to V105 are taken on other branches (V104 and V105 by feature/spa-website-reader), so this starts at V106.
-- Browser (VAPID Web Push) subscriptions of spa owners and front-desk staff, one per browser and spa.
CREATE TABLE staff_push_subscription (
    id            BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id       BIGINT        NOT NULL,
    spa_id        BIGINT        NOT NULL,
    endpoint      VARCHAR(1024) CHARACTER SET ascii NOT NULL,
    endpoint_hash CHAR(64)      CHARACTER SET ascii NOT NULL,
    p256dh        VARCHAR(128)  CHARACTER SET ascii NOT NULL,
    auth          VARCHAR(64)   CHARACTER SET ascii NOT NULL,
    user_agent    VARCHAR(255)  NULL,
    created_at    DATETIME(6)   NOT NULL,
    last_used_at  DATETIME(6)   NULL,
    UNIQUE KEY ux_staff_push_endpoint_spa (endpoint_hash, spa_id),
    INDEX ix_staff_push_spa (spa_id),
    INDEX ix_staff_push_user (user_id),
    FOREIGN KEY (user_id) REFERENCES app_user (id) ON DELETE CASCADE,
    FOREIGN KEY (spa_id) REFERENCES spa (id) ON DELETE CASCADE
);
