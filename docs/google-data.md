# Google data collector

Collects Google Maps data through scrape.do and keeps it in Nirvana's own tables, so spa pages
stop calling Google Places for every visitor.

1. **New spas first.** About 63 tier 1 and tier 2 cities are covered by a grid of map points 4 km
   apart. At each point it searches "spa" and "massage", and fetches a further page only while
   pages come back full. Results that aren't spas (salons, gyms, clinics) are dropped. The rest
   go through the normal lead import, which skips spas already known. With **List new spas
   straight away** on (the default), each spa new to Nirvana is listed at once: bookable, with the
   starter menu and 7 days of times, the same way leads have been onboarded before.
2. **Then details and reviews.** Once every city page is done, every active spa with a Google
   Place ID gets one call for its listing details (rating, review count, hours, amenities, rating
   breakdown, phone, website) and two calls for its 40 newest reviews, including owner replies.
   This covers the spas just listed too. It also keeps the photos guests attached to those reviews.

Up to 10 requests run at once (scrape.do's limit). Each worker takes the next page or spa as soon
as it finishes one.

## Turning it on

1. On the server, add the token to `app.env`:

   ```
   SCRAPEDO_TOKEN=<your scrape.do token>
   ```

2. Restart the app (`docker compose up -d app`).
3. Sign in as an admin and open **Admin › Google data collector** (`/admin/google-data`).
4. Choose whether to **List new spas straight away**, optionally set **Stop at credits**, then press
   **Start collecting**. The page refreshes every 5 seconds while the collector runs. **Pause** stops it once the requests in flight finish.
   Restarting the app keeps its place.

The integrations page shows whether the token is set. The token is never shown or logged.

## Credits

Each successful call costs 10 credits; failed calls cost nothing.

| Work | Calls | Credits |
|---|---|---|
| One listed spa | 3 | 30 |
| ~4,800 listed spas | ~14,400 | ~144,000 |
| First search page at every city point (2,414 pages) | 2,414 | ~24,000 |
| Further pages where the first was full | varies | budget ~30,000–60,000 more |

The collector stops by itself when credits left fall to the floor (10,000 by default), so a
month's allowance can't be used up by accident. Press Start again after the monthly reset to
carry on where it stopped.

## What spa pages show

- **Google reviews** come from `spa_google_review`, newest first, when the spa has been
  collected. Otherwise the page asks Google Places live, as before.
- **Google photos:** scrape.do's place data doesn't include a listing's photo gallery, only photos
  attached to reviews. Spas with collected review photos show those. Other spas still load photos
  live from Google Places.

## Tables

- `spa_google_profile`: one row per listed spa with its details and collection status
  (`PENDING`, `DONE`, `NOT_FOUND`, `FAILED` after 3 tries).
- `spa_google_review`: the reviews, unique per spa and Google review id.
- `lead_harvest_page`: every city search page, planned or fetched, so no page is paid for twice.
- `google_data_job`: on/off switch, credit floor and why the collector last stopped.

**Try failed ones again** on the admin page re-queues spas and pages that failed.
