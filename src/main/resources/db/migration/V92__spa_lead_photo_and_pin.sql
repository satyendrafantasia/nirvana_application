-- The spa's main Google Maps photo (a link to Google's copy, not stored here) and the PIN code from its address.
-- The photo becomes the spa's listing photo when the lead is onboarded, until the owner uploads their own.
ALTER TABLE spa_lead ADD COLUMN photo_url VARCHAR(1000) NULL;
ALTER TABLE spa_lead ADD COLUMN postal_code VARCHAR(6) NULL;

-- The PIN is the six digits near the end of the address: "…, Tamil Nadu 600040, India".
UPDATE spa_lead SET postal_code = LEFT(REGEXP_SUBSTR(address, '[0-9]{6}(, *[A-Za-z ]*)?$'), 6)
 WHERE postal_code IS NULL AND address REGEXP '[0-9]{6}(, *[A-Za-z ]*)?$';
