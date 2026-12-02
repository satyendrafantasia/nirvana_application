package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A listed spa's Google reviews and photos as collected into our own tables, in the shape the spa
 * page already reads from Google Places, so the page shows them without a call to Google.
 */
@Service
@RequiredArgsConstructor
public class StoredGoogleListing {

    /** Photo ids for stored images look like "stored-3". */
    public static final String PHOTO_PREFIX = "stored-";
    private static final int MAX_BYTES = 5 * 1024 * 1024;

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER).build();

    /** Stored reviews, newest first, or null when none were collected for this spa. */
    public ObjectNode reviews(long spaId, String placeId) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT review_id, rating, text_body, published_at, relative_date, author_name, author_url, author_photo_url,
                       owner_reply, review_url
                  FROM spa_google_review WHERE spa_id=? ORDER BY published_at IS NULL, published_at DESC, id LIMIT ?""", spaId, SpaGoogleEnricher.REVIEWS_KEPT);
        if (rows.isEmpty()) return null;
        ObjectNode out = base(spaId, placeId);
        ArrayNode reviews = out.putArray("reviews");
        for (Map<String, Object> r : rows) {
            ObjectNode review = reviews.addObject();
            review.put("name", "stored/" + r.get("review_id"));
            if (r.get("rating") instanceof Number n) review.put("rating", n.intValue());
            if (r.get("text_body") != null) review.putObject("text").put("text", (String) r.get("text_body"));
            String when = relative(r.get("published_at"), (String) r.get("relative_date"));
            if (when != null) review.put("relativePublishTimeDescription", when);
            LocalDateTime published = local(r.get("published_at"));
            if (published != null) review.put("publishTime", published + "Z");
            ObjectNode author = review.putObject("authorAttribution");
            if (r.get("author_name") != null) author.put("displayName", (String) r.get("author_name"));
            if (r.get("author_url") != null) author.put("uri", (String) r.get("author_url"));
            if (r.get("author_photo_url") != null) author.put("photoUri", (String) r.get("author_photo_url"));
            if (r.get("review_url") != null) review.put("googleMapsUri", (String) r.get("review_url"));
            if (r.get("owner_reply") != null) review.put("ownerReply", (String) r.get("owner_reply"));
        }
        return out;
    }

    /** Additional stored slides. Return null only when the cover has no stored gallery to follow it. */
    public ObjectNode photos(long spaId, String placeId, List<String> own, String cover) {
        Set<String> known = new HashSet<>();
        if (cover != null && !cover.isBlank()) known.add(galleryKey(cover));
        if (own != null) for (String url : own) {
            if (url != null && !url.isBlank()) known.add(galleryKey(url));
        }
        List<String> images = images(spaId);
        boolean hasOwnGallery = known.size() > 1;
        ObjectNode out = base(spaId, placeId);
        ArrayNode photos = out.putArray("photos");
        for (int i = 0; i < images.size(); i++) {
            if (known.add(GooglePhotoPrefetch.photoKey(images.get(i)))) photos.addObject().put("name", PHOTO_PREFIX + i);
        }
        return hasOwnGallery || !photos.isEmpty() ? out : null;
    }

    private static String galleryKey(String url) {
        return SpaGoogleEnricher.googleImage(url) ? GooglePhotoPrefetch.photoKey(url) : url;
    }

    /** One stored photo, fetched from Google's image host and passed on. */
    public ResponseEntity<byte[]> image(long spaId, String photoId) {
        int index;
        try {
            index = Integer.parseInt(photoId.substring(PHOTO_PREFIX.length()));
        } catch (RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such photo.");
        }
        List<String> images = images(spaId);
        if (index < 0 || index >= images.size()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such photo.");
        URI uri = URI.create(sized(images.get(index)));
        try {
            HttpResponse<InputStream> res = http.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(15)).GET().build(),
                    HttpResponse.BodyHandlers.ofInputStream());
            try (InputStream body = res.body()) {
                String type = res.headers().firstValue("content-type").orElse("");
                MediaType media;
                try { media = MediaType.parseMediaType(type); } catch (RuntimeException e) { media = null; }
                if (res.statusCode() != 200 || media == null || !"image".equals(media.getType())
                        || !Set.of("jpeg", "png", "webp", "gif", "avif").contains(media.getSubtype())) {
                    throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Photo unavailable.");
                }
                byte[] bytes = body.readNBytes(MAX_BYTES + 1);
                if (bytes.length > MAX_BYTES) throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Photo unavailable.");
                return ResponseEntity.ok().contentType(new MediaType(media.getType(), media.getSubtype()))
                        .cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePublic()).body(bytes);
            }
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Photo unavailable.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Photo unavailable.");
        }
    }

    private List<String> images(long spaId) {
        String stored = jdbc.query("SELECT images_json FROM spa_google_profile WHERE spa_id=?", rs -> rs.next() ? rs.getString(1) : null, spaId);
        List<String> out = new ArrayList<>();
        if (stored == null) return out;
        try {
            for (JsonNode n : json.readTree(stored)) if (n.isTextual() && SpaGoogleEnricher.googleImage(n.asText())) out.add(n.asText());
        } catch (IOException ignored) {
            // Unreadable: show none.
        }
        return out;
    }

    /** Google image links end in a size such as "=w80-h106-k-no"; ask for an 800 px copy. */
    static String sized(String url) {
        if (!url.contains("googleusercontent.com")) return url;
        return url.replaceFirst("=[a-z]\\d+[^/=]*$", "") + "=w800-h600-k-no";
    }

    private ObjectNode base(long spaId, String placeId) {
        ObjectNode out = json.createObjectNode();
        out.put("id", placeId);
        out.put("source", "stored");
        Map<String, Object> p = jdbc.queryForList("SELECT rating, review_count, reviews_fetched_at FROM spa_google_profile WHERE spa_id=?", spaId)
                .stream().findFirst().orElse(Map.of());
        if (p.get("rating") instanceof Number n) out.put("rating", n.doubleValue());
        if (p.get("review_count") instanceof Number n) out.put("userRatingCount", n.intValue());
        LocalDateTime collected = local(p.get("reviews_fetched_at"));
        if (collected != null) out.put("collectedAt", collected + "Z");
        return out;
    }

    /** A DATETIME column as the driver hands it back (LocalDateTime or Timestamp). */
    private static LocalDateTime local(Object v) {
        return v instanceof LocalDateTime t ? t : v instanceof java.sql.Timestamp ts ? ts.toLocalDateTime() : null;
    }

    /** "3 months ago", worked out from the date when we have it, so it stays right as time passes. */
    static String relative(Object publishedAt, String fallback) {
        LocalDateTime at = local(publishedAt);
        if (at == null) return fallback;
        long days = Duration.between(at, LocalDateTime.now(ZoneOffset.UTC)).toDays();
        if (days < 1) return "today";
        if (days < 7) return days == 1 ? "a day ago" : days + " days ago";
        if (days < 30) return days < 14 ? "a week ago" : (days / 7) + " weeks ago";
        if (days < 365) return days < 60 ? "a month ago" : (days / 30) + " months ago";
        return days < 730 ? "a year ago" : (days / 365) + " years ago";
    }
}
