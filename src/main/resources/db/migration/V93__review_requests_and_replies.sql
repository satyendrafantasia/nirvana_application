-- One "How was your visit?" email per completed booking; null while one may still be sent.
ALTER TABLE booking ADD COLUMN review_requested_at DATETIME(6) NULL;
CREATE INDEX idx_booking_review_request ON booking (status, review_requested_at, completed_at);

-- Spa ratings now count the guests' own reviews. Spas without any keep what they show today.
UPDATE spa s JOIN (SELECT spa_id, AVG(rating) avg_rating, COUNT(*) n FROM review WHERE is_visible = 1 GROUP BY spa_id) r
    ON r.spa_id = s.id
   SET s.rating_avg = ROUND(r.avg_rating, 2), s.rating_count = r.n;
