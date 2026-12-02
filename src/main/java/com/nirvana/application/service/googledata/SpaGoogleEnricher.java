package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Collects one listed spa's Google Maps details and its newest reviews through scrape.do and keeps
 * them in spa_google_profile and spa_google_review. Two calls per spa: the listing, then one page
 * of reviews, of which the 5 newest are kept.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SpaGoogleEnricher {

    /** Newest reviews kept per spa; the first page of reviews has them all. */
    public static final int REVIEWS_KEPT = 5;
    /** Tries before a spa is left as FAILED. */
    static final int MAX_ATTEMPTS = 3;

    private final ScrapeDoClient scrapeDo;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final ListingPhotoStore photoStore;

    /** Spa ids with a Google listing that still need collecting, most-reviewed first. */
    public java.util.List<Long> pending(int limit) {
        return jdbc.queryForList("""
                SELECT s.id FROM spa s LEFT JOIN spa_google_profile p ON p.spa_id = s.id
                 WHERE s.google_place_id IS NOT NULL AND s.google_place_id <> '' AND s.is_active = 1
                   AND (p.spa_id IS NULL OR (p.status = 'PENDING' AND p.attempts < ?))
                 ORDER BY s.rating_count DESC, s.id LIMIT ?""", Long.class, MAX_ATTEMPTS, limit);
    }

    /** Like {@link #pending(int)}, but only spas within these cities (the ones an admin imported). */
    public java.util.List<Long> pendingNear(java.util.List<LeadHarvester.City> areas, int limit) {
        if (areas.isEmpty()) return java.util.List.of();
        StringBuilder where = new StringBuilder();
        java.util.List<Object> args = new java.util.ArrayList<>();
        for (LeadHarvester.City c : areas) {
            double r = c.radiusKm() + LeadHarvester.STEP_KM / 2;
            double dLat = r / 111.0, dLng = r / (111.0 * Math.cos(Math.toRadians(c.lat())));
            where.append(where.length() == 0 ? "" : " OR ").append("(s.latitude BETWEEN ? AND ? AND s.longitude BETWEEN ? AND ?)");
            args.addAll(java.util.List.of(c.lat() - dLat, c.lat() + dLat, c.lng() - dLng, c.lng() + dLng));
        }
        args.add(MAX_ATTEMPTS);
        args.add(limit);
        return jdbc.queryForList("""
                SELECT s.id FROM spa s LEFT JOIN spa_google_profile p ON p.spa_id = s.id
                 WHERE s.google_place_id IS NOT NULL AND s.google_place_id <> '' AND s.is_active = 1
                   AND (""" + where + """
                )
                   AND (p.spa_id IS NULL OR (p.status = 'PENDING' AND p.attempts < ?))
                 ORDER BY s.rating_count DESC, s.id LIMIT ?""", Long.class, args.toArray());
    }

    /** Collects one spa. Errors are recorded on its profile; running out of credits is passed on. */
    public void enrich(long spaId) {
        String placeId = jdbc.query("SELECT google_place_id FROM spa WHERE id=?", rs -> rs.next() ? rs.getString(1) : null, spaId);
        if (placeId == null || placeId.isBlank()) return;
        ensureRow(spaId, placeId);
        try {
            JsonNode place = scrapeDo.place(placeId).path("place_results");
            if (place.isMissingNode() || place.isEmpty()) throw new ScrapeDoClient.ScrapeDoException("Empty listing", true, false);
            String dataId = text(place, "data_id");
            // The carousel shows the listing's own photos only, not the ones in reviews.
            Set<String> images = listingTiles(place);
            saveDetails(spaId, place);

            JsonNode body = scrapeDo.reviews(dataId, placeId, null);
            JsonNode topics = body.path("topics").isArray() ? body.get("topics") : null;
            int kept = 0;
            for (JsonNode r : body.path("reviews")) {
                if (kept++ >= REVIEWS_KEPT) break;
                saveReview(spaId, r);
            }
            // Added to the photos stored, so the gallery photos the photo collection found are kept. The photo
            // collection still reads this spa's gallery, which the details call does not have.
            if (!images.isEmpty()) photoStore.mergeListing(spaId, images, GooglePhotoPrefetch.MAX_STORED, false);
            jdbc.update("""
                    UPDATE spa_google_profile SET topics_json=COALESCE(?,topics_json), status='DONE', last_error=NULL,
                           reviews_fetched_at=?, updated_at=? WHERE spa_id=?""",
                    topics == null ? null : topics.toString(), now(), now(), spaId);
        } catch (ScrapeDoClient.ScrapeDoException e) {
            if (e.outOfCredits()) {
                jdbc.update("UPDATE spa_google_profile SET last_error=?, updated_at=? WHERE spa_id=?", clip(e.getMessage(), 500), now(), spaId);
                throw e;
            }
            jdbc.update("""
                    UPDATE spa_google_profile SET
                           status = CASE WHEN ? THEN 'NOT_FOUND' WHEN attempts+1 >= ? THEN 'FAILED' ELSE 'PENDING' END,
                           attempts=attempts+1, last_error=?, updated_at=?
                     WHERE spa_id=?""", e.notFound(), MAX_ATTEMPTS, clip(e.getMessage(), 500), now(), spaId);
        } catch (RuntimeException e) {
            log.warn("Collecting Google data for spa {} failed", spaId, e);
            jdbc.update("""
                    UPDATE spa_google_profile SET status = CASE WHEN attempts+1 >= ? THEN 'FAILED' ELSE 'PENDING' END,
                           attempts=attempts+1, last_error=?, updated_at=? WHERE spa_id=?""",
                    MAX_ATTEMPTS, clip(e.getClass().getSimpleName() + ": " + e.getMessage(), 500), now(), spaId);
        }
    }

    private void ensureRow(long spaId, String placeId) {
        jdbc.update("""
                INSERT INTO spa_google_profile (spa_id, google_place_id, status, attempts, updated_at) VALUES (?,?, 'PENDING', 0, ?)
                ON DUPLICATE KEY UPDATE google_place_id=VALUES(google_place_id)""", spaId, placeId, now());
    }

    private void saveDetails(long spaId, JsonNode p) {
        jdbc.update("""
                UPDATE spa_google_profile SET google_data_id=?, google_cid=?, rating=?, review_count=?, types_json=?, hours_json=?,
                       amenities_json=?, rating_summary_json=?, phone=?, website=?, plus_code=?, details_fetched_at=?, updated_at=?
                 WHERE spa_id=?""",
                clip(text(p, "data_id"), 64), clip(digits(text(p, "data_cid")), 25), rating(p.path("rating")), count(p.path("reviews")),
                jsonOrNull(p.path("type")), jsonOrNull(p.path("hours")), jsonOrNull(p.path("extensions")),
                jsonOrNull(p.path("rating_summary")), clip(text(p, "phone"), 32), clip(httpUrl(text(p, "website")), 1000),
                clip(text(p, "plus_code"), 100), now(), now(), spaId);
    }

    void saveReview(long spaId, JsonNode r) {
        String id = clip(text(r, "review_id"), 255);
        if (id == null) return;
        JsonNode user = r.path("user");
        String body = text(r.path("extracted_snippet"), "original");
        if (body == null) body = text(r, "snippet");
        JsonNode reply = r.path("response");
        String replyText = reply.isObject() ? text(reply.path("extracted_snippet"), "original") : null;
        if (replyText == null && reply.isObject()) replyText = text(reply, "snippet");
        ArrayNode imgs = json.createArrayNode();
        for (JsonNode img : r.path("images")) if (img.isTextual() && googleImage(img.asText())) imgs.add(img.asText());
        jdbc.update("""
                INSERT INTO spa_google_review (spa_id, review_id, rating, text_body, published_at, relative_date, author_name, author_url,
                       author_photo_url, author_review_count, author_local_guide, likes, images_json, owner_reply, owner_reply_at,
                       review_url, fetched_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON DUPLICATE KEY UPDATE rating=VALUES(rating), text_body=VALUES(text_body), published_at=VALUES(published_at),
                       relative_date=VALUES(relative_date), author_name=VALUES(author_name), author_photo_url=VALUES(author_photo_url),
                       author_review_count=VALUES(author_review_count), likes=VALUES(likes), images_json=VALUES(images_json),
                       owner_reply=VALUES(owner_reply), owner_reply_at=VALUES(owner_reply_at), fetched_at=VALUES(fetched_at)""",
                spaId, id, stars(r.path("rating")), body, instant(text(r, "iso_date")), clip(text(r, "date"), 50),
                clip(text(user, "name"), 255), clip(httpUrl(text(user, "link")), 500), clip(httpUrl(text(user, "thumbnail")), 1000),
                count(user.path("reviews")), user.path("local_guide").asBoolean(false), count(r.path("likes")),
                imgs.isEmpty() ? null : imgs.toString(), replyText, instant(text(reply, "iso_date")),
                clip(httpUrl(text(r, "link")), 1000), now());
    }

    static Set<String> listingTiles(JsonNode place) {
        Set<String> tiles = new LinkedHashSet<>();
        addListingTile(tiles, text(place, "thumbnail"));
        for (JsonNode tile : place.path("images")) {
            String category = tile.path("title").asText("").toLowerCase(java.util.Locale.ROOT);
            if (category.contains("review") || category.contains("street view") || category.contains("video")) continue;
            addListingTile(tiles, tile.isTextual() ? tile.asText() : text(tile, "thumbnail"));
        }
        return tiles;
    }

    private static void addListingTile(Set<String> tiles, String url) {
        if (!googleImage(url)) return;
        String path = java.net.URI.create(url).getPath();
        if (!path.startsWith("/a/") && !path.startsWith("/a-/")
                && !path.startsWith("/geougc/") && !path.startsWith("/geougc-cs/")) tiles.add(url);
    }

    /** Only Google's own image hosts, over https. */
    static boolean googleImage(String url) {
        if (url == null || url.length() > 1000) return false;
        try {
            java.net.URI u = java.net.URI.create(url);
            return "https".equals(u.getScheme()) && u.getHost() != null
                    && (u.getHost().endsWith(".googleusercontent.com") || u.getHost().endsWith(".ggpht.com"));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private String jsonOrNull(JsonNode n) {
        return n == null || n.isMissingNode() || n.isNull() || (n.isContainerNode() && n.isEmpty()) ? null : n.toString();
    }

    static String text(JsonNode n, String field) {
        if (n == null) return null;
        JsonNode v = n.path(field);
        if (!v.isValueNode() || v.isNull()) return null;
        String s = v.asText().strip();
        return s.isEmpty() ? null : s;
    }

    private static BigDecimal rating(JsonNode n) {
        try {
            BigDecimal d = new BigDecimal(n.asText("").strip());
            return d.signum() < 0 || d.compareTo(BigDecimal.valueOf(5)) > 0 ? null : d.setScale(1, java.math.RoundingMode.HALF_UP);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static Integer stars(JsonNode n) {
        BigDecimal d = rating(n);
        return d == null ? null : d.intValue();
    }

    private static Integer count(JsonNode n) {
        String s = n.asText("").replaceAll("[^0-9]", "");
        if (s.isEmpty() || s.length() > 9) return null;
        return Integer.parseInt(s);
    }

    private static String digits(String s) {
        return s != null && s.matches("\\d{1,25}") ? s : null;
    }

    private static String httpUrl(String s) {
        return s != null && (s.startsWith("https://") || s.startsWith("http://")) ? s : null;
    }

    private static LocalDateTime instant(String iso) {
        if (iso == null) return null;
        try {
            return OffsetDateTime.parse(iso).withOffsetSameInstant(ZoneOffset.UTC).toLocalDateTime();
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static String clip(String s, int max) {
        return s == null ? null : s.length() <= max ? s : s.substring(0, max);
    }

    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC);
    }
}
