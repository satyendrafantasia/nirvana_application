package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class ListingPhotoStore {
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    /** Both collectors lock only while merging, after the provider has replied. */
    @Transactional
    public int mergeListing(long spaId, Collection<String> found, int max, boolean completedRefresh) {
        String previous = jdbc.queryForObject("SELECT images_json FROM spa_google_profile WHERE spa_id=? FOR UPDATE", String.class, spaId);
        Map<String, String> photos = new LinkedHashMap<>();
        if (previous != null) {
            try {
                JsonNode existing = json.readTree(previous);
                if (!existing.isArray()) throw new IllegalStateException("Stored gallery is not a list");
                for (JsonNode photo : existing) {
                    String url = photo.asText();
                    // Older collectors mixed review images into this column.
                    if (completedRefresh && url.contains("/geougc/")) continue;
                    photos.putIfAbsent(GooglePhotoPrefetch.photoKey(url), url);
                }
            } catch (IOException e) {
                throw new IllegalStateException("Cannot read the stored gallery", e);
            }
        }
        for (String url : found) {
            if (photos.size() >= max) break;
            if (SpaGoogleEnricher.googleImage(url)) photos.putIfAbsent(GooglePhotoPrefetch.photoKey(url), url);
        }
        if (!photos.isEmpty()) jdbc.update("UPDATE spa_google_profile SET images_json=? WHERE spa_id=?",
                json.valueToTree(photos.values()).toString(), spaId);
        if (completedRefresh) jdbc.update("""
                UPDATE spa_google_profile SET photos_status='DONE', photo_attempts=0,
                       last_error=NULLIF(last_error, ?),
                       photos_fetched_at=UTC_TIMESTAMP(6), updated_at=UTC_TIMESTAMP(6) WHERE spa_id=?""",
                GooglePhotoPrefetch.EMPTY_GALLERY_ERROR, spaId);
        return photos.size();
    }

    /** First-time partial results are useful; an incomplete refresh must preserve the previous gallery verbatim. */
    public void seedIfEmpty(long spaId, Collection<String> found, int max) {
        Map<String,String> tiles = new LinkedHashMap<>();
        for (String url : found) {
            if (tiles.size() >= max) break;
            tiles.putIfAbsent(GooglePhotoPrefetch.photoKey(url), url);
        }
        if (!tiles.isEmpty()) jdbc.update("""
                UPDATE spa_google_profile SET images_json=? WHERE spa_id=?
                   AND (images_json IS NULL OR JSON_LENGTH(images_json)=0)""", json.valueToTree(tiles.values()).toString(), spaId);
    }
}
