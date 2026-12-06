-- nirvana:rollback-compatible
-- Existing sessions reauthenticate before changing contacts. The previous app ignores these columns.
ALTER TABLE refresh_token
  ADD COLUMN authenticated_at DATETIME(6) NULL,
  ADD COLUMN authenticated_google_email VARCHAR(254) NULL;

CREATE TABLE customer_contact_change (
  user_id BIGINT PRIMARY KEY,
  request_id CHAR(36) NOT NULL,
  session_family CHAR(36) NOT NULL,
  channel VARCHAR(8) NOT NULL,
  destination VARCHAR(254) NOT NULL,
  original_contact VARCHAR(254) NULL,
  sms_hash VARCHAR(100) NULL,
  expires_at DATETIME(6) NOT NULL,
  FOREIGN KEY (user_id) REFERENCES app_user(id) ON DELETE CASCADE
);
