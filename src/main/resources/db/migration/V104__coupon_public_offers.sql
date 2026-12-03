-- nirvana:rollback-compatible
-- Adds a column with a default; the previous release never reads it, so codes simply stay private.
-- A spa owner can choose to list a discount code on the public Offers page. Off for every existing code.
ALTER TABLE coupon ADD COLUMN show_on_offers BOOLEAN NOT NULL DEFAULT FALSE;
