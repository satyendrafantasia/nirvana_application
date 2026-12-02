# Google data collector

Collects Google Maps data through scrape.do and keeps it in Nirvana's own tables, so spa pages
stop calling Google Places for every visitor.

1. **New spas first.** 150 cities are covered: 12 tier 1, 106 tier 2 and 32 holiday and wellness towns (Rishikesh, Manali, Munnar, North and South Goa and the like). Each is covered by a grid of map points 4 km
   apart. At each point it searches "spa" and "massage", and fetches a further page only while
   pages come back full. Results that aren't spas (salons, gyms, clinics) are dropped. The rest
   go through the normal lead import, which skips spas already known. With **List new spas
   straight away** on (the default), each spa new to Nirvana is listed at once: bookable, with the
   starter menu and 7 days of times, the same way leads have been onboarded before.
2. **Then details and reviews.** Once every city page is done, every active spa with a Google
   Place ID gets one call for its listing details (rating, review count, hours, amenities, rating
   breakdown, phone, website) and one call for its reviews, of which the 5 newest are kept, with owner replies.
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
4. Import a city or area (below), or press **Search all cities** for the whole list. The page
   refreshes while the collector runs. **Pause** stops it once the requests in flight finish.
   Restarting the app keeps its place. Cities added to the list in a new version are planned the
   next time **Search all cities** is pressed; pages already fetched are never fetched again.

## Importing one city or area

Under **Import a city or area**, type a city on the list (other names work too: Gurgaon, Bangalore,
Pondicherry) or any place, like "Sector 29, Gurugram" or "Kasol". Then choose:

- **Divide into:** 4 km areas suit most cities. 2 km areas search a crowded centre more closely, with
  the map zoomed in, and find spas that a 4 km search would push off its 20 results.
- **Search out to:** how far from the centre. Cities on the list have their own distance; any other
  place defaults to 5 km (up to 30).
- **Then collect Google details and reviews** for the spas there (20 credits a spa).

**Preview searches** shows the server's canonical city, actual radius, areas, queued searches and their
credit cost. Previewing makes no provider calls and writes no data. **Confirm import** applies the
same plan; if the count changed, preview it again. An unknown place costs one additional lookup
(10 credits) on confirmation. Later pagination and optional spa details can cost extra.

Only matching grid points, keywords and map zoom are promoted. An ordinary import skips completed
searches and resumes matching pending pages. **Search again** resets just the matching first pages
and rediscovers their continuation pages. Searches outside the selected footprint keep their progress.

The city goes to the front of the queue. If the collector is stopped, it runs only the cities you
imported, collects their spas' details if asked, and stops. If **Search all cities** is running,
the city jumps ahead and the all-cities run carries on afterwards. Import several cities and they
run in the order you asked.

The **Cities** table lists every city and place with the spas Nirvana already lists there, the
searches done and the new spas found. **Import** on a row uses the options above. **Search again**
on a finished city searches it afresh for spas opened since.

The integrations page shows whether the token is set. The token is never shown or logged.

## Credits

The Maps plugin costs 10 credits per successful call. The optional rendered gallery is budgeted
at 25 more per spa. Both jobs share one request limit in the running API process
(`scrapedo.workers`, at most 10). Every paid attempt, including a retry, reserves its cost
above the current admin credit floor. An unknown balance blocks spending. An ambiguous
timeout retains its debit until the balance is refreshed.

| Work | Calls | Credits |
|---|---|---|
| One listed spa | 2 | 20 |
| ~26,000 listed spas | ~52,000 | ~520,000 |
| First search page at every city point (3,836 pages) | 3,836 | ~38,000 |
| Further pages where the first was full | varies | budget ~30,000–60,000 more |

The collector stops by itself when credits left fall to the floor (10,000 by default), so a
month's allowance can't be used up by accident. Press Start again after the monthly reset to
carry on where it stopped.

## What spa pages show

- **Google reviews** come from `spa_google_review`, newest first, when the spa has been
  collected. Otherwise the page asks Google Places live, as before.
- **Google photos:** the carousel starts with the cover. On Next or swipe, a linked spa with no
  additional stored gallery uses Google Places on demand. Both collectors merge listing photos
  under a database row lock. An incomplete refresh preserves the previous gallery and its
  last successful refresh time. On the first attempt, usable listing tiles can be served while
  the gallery is pending retry. Bulk photo collection has its own pause switch and defaults
  to an inactive cron.

## Tables

- `spa_google_profile`: one row per listed spa with its details and collection status
  (`PENDING`, `DONE`, `NOT_FOUND`, `FAILED` after 3 tries).
- `spa_google_review`: the reviews, unique per spa and Google review id.
- `lead_harvest_page`: every city search page, planned or fetched, so no page is paid for twice.
  `priority` puts imported cities first, in the order asked.
- `lead_harvest_city`: each city or place an admin imported, with its centre, distance and area size.
- `google_data_job`: on/off switch, credit floor and why the collector last stopped.

**Try failed ones again** on the admin page re-queues spas and pages that failed.
