-- Guests report a review once each; admins hide or restore reviews with a reason.
CREATE TABLE review_report (
  review_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  reason VARCHAR(300) NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (review_id, user_id),
  CONSTRAINT fk_review_report_review FOREIGN KEY (review_id) REFERENCES review (id) ON DELETE CASCADE,
  CONSTRAINT fk_review_report_user FOREIGN KEY (user_id) REFERENCES app_user (id) ON DELETE CASCADE
);
ALTER TABLE review
  ADD COLUMN moderated_at DATETIME(6) NULL,
  ADD COLUMN moderated_by BIGINT NULL,
  ADD COLUMN moderation_reason VARCHAR(500) NULL;

-- An admin can take a spa off the site for a while; suspended_at says it was a suspension, not KYC.
ALTER TABLE spa
  ADD COLUMN suspended_at DATETIME(6) NULL,
  ADD COLUMN suspended_by BIGINT NULL,
  ADD COLUMN suspension_reason VARCHAR(500) NULL;
