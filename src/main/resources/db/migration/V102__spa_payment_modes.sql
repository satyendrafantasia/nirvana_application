-- nirvana:rollback-compatible
-- Adds a column with a default; the previous release never reads it and keeps offering both ways to pay.
-- How a spa takes payment for bookings customers make themselves: ONLINE (Razorpay only), AT_SPA (pay at the
-- spa only) or BOTH. Desk bookings, accepted requests and package sessions are not affected.
ALTER TABLE spa ADD COLUMN payment_modes VARCHAR(16) NOT NULL DEFAULT 'BOTH';
