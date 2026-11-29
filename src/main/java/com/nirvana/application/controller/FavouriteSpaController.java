package com.nirvana.application.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A signed-in guest's saved spas: the heart on a spa page and the "Saved spas" list. */
@RestController
@RequestMapping("/api/me/favourites")
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class FavouriteSpaController {

    static final int MAX_SAVED = 200;

    private final JdbcTemplate db;
    private final ObjectMapper json;

    public record Saved(Long spaId, String name, String city, Float rating, Integer ratingCount, String photo) {}

    @GetMapping
    public List<Saved> list() {
        return db.query("""
                SELECT s.id, s.name, s.city, s.rating_avg, s.rating_count, s.images
                  FROM user_favorite_spa f JOIN spa s ON s.id = f.spa_id
                 WHERE f.user_id = ? AND s.is_active = 1 AND s.is_verified = 1
                 ORDER BY f.created_at DESC, f.id DESC""",
                (rs, i) -> new Saved(rs.getLong("id"), rs.getString("name"), rs.getString("city"),
                        (Float) rs.getObject("rating_avg", Float.class), (Integer) rs.getObject("rating_count", Integer.class),
                        firstPhoto(rs.getString("images"))),
                SecurityUtils.getCurrentUserId());
    }

    /** Just the ids, so search results and spa pages can show which hearts are filled. */
    @GetMapping("/ids")
    public List<Long> ids() {
        return db.queryForList("SELECT spa_id FROM user_favorite_spa WHERE user_id = ?", Long.class, SecurityUtils.getCurrentUserId());
    }

    @PutMapping("/{spaId}")
    @Transactional
    public Map<String, Object> save(@PathVariable long spaId) {
        Long user = SecurityUtils.getCurrentUserId();
        Integer spa = db.queryForObject("SELECT COUNT(*) FROM spa WHERE id = ? AND is_active = 1 AND is_verified = 1", Integer.class, spaId);
        if (spa == null || spa == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Spa not found");
        Integer count = db.queryForObject("SELECT COUNT(*) FROM user_favorite_spa WHERE user_id = ?", Integer.class, user);
        if (count != null && count >= MAX_SAVED)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You can save up to " + MAX_SAVED + " spas. Remove one to add another.");
        db.update("""
                INSERT IGNORE INTO user_favorite_spa (created_at, updated_at, version, spa_id, user_id)
                VALUES (UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), 0, ?, ?)""", spaId, user);
        return state(spaId, true);
    }

    @DeleteMapping("/{spaId}")
    public Map<String, Object> remove(@PathVariable long spaId) {
        db.update("DELETE FROM user_favorite_spa WHERE user_id = ? AND spa_id = ?", SecurityUtils.getCurrentUserId(), spaId);
        return state(spaId, false);
    }

    public record SavedTherapist(Long therapistId, String name, Long spaId, String spaName, String photo) {}

    /** Therapists the guest liked, so they can ask for them again. Only those still working at a live spa. */
    @GetMapping("/therapists")
    public List<SavedTherapist> therapists() {
        return db.query("""
                SELECT t.id, COALESCE(NULLIF(TRIM(t.display_name), ''), t.name) AS name, s.id AS spa_id, s.name AS spa_name,
                       t.profile_image_url
                  FROM user_favorite_therapist f JOIN therapist t ON t.id = f.therapist_id JOIN spa s ON s.id = t.spa_id
                 WHERE f.user_id = ? AND t.is_active = 1 AND s.is_active = 1 AND s.is_verified = 1
                 ORDER BY f.created_at DESC, f.id DESC""",
                (rs, i) -> new SavedTherapist(rs.getLong(1), rs.getString(2), rs.getLong(3), rs.getString(4), rs.getString(5)),
                SecurityUtils.getCurrentUserId());
    }

    @GetMapping("/therapists/ids")
    public List<Long> therapistIds() {
        return db.queryForList("SELECT therapist_id FROM user_favorite_therapist WHERE user_id = ?", Long.class, SecurityUtils.getCurrentUserId());
    }

    @PutMapping("/therapists/{therapistId}")
    @Transactional
    public Map<String, Object> saveTherapist(@PathVariable long therapistId) {
        Long user = SecurityUtils.getCurrentUserId();
        Integer found = db.queryForObject("""
                SELECT COUNT(*) FROM therapist t JOIN spa s ON s.id = t.spa_id
                 WHERE t.id = ? AND t.is_active = 1 AND s.is_active = 1 AND s.is_verified = 1""", Integer.class, therapistId);
        if (found == null || found == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Therapist not found");
        Integer count = db.queryForObject("SELECT COUNT(*) FROM user_favorite_therapist WHERE user_id = ?", Integer.class, user);
        if (count != null && count >= MAX_SAVED)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You can save up to " + MAX_SAVED + " therapists.");
        if (db.queryForObject("SELECT COUNT(*) FROM user_favorite_therapist WHERE user_id = ? AND therapist_id = ?", Integer.class, user, therapistId) == 0)
            db.update("""
                    INSERT INTO user_favorite_therapist (created_at, updated_at, version, therapist_id, user_id)
                    VALUES (UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), 0, ?, ?)""", therapistId, user);
        return Map.of("therapistId", therapistId, "saved", true);
    }

    @DeleteMapping("/therapists/{therapistId}")
    public Map<String, Object> removeTherapist(@PathVariable long therapistId) {
        db.update("DELETE FROM user_favorite_therapist WHERE user_id = ? AND therapist_id = ?", SecurityUtils.getCurrentUserId(), therapistId);
        return Map.of("therapistId", therapistId, "saved", false);
    }

    private static Map<String, Object> state(long spaId, boolean saved) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("spaId", spaId);
        m.put("saved", saved);
        return m;
    }

    private String firstPhoto(String imagesJson) {
        if (imagesJson == null || imagesJson.isBlank()) return null;
        try {
            var node = json.readTree(imagesJson);
            if (node.isArray() && !node.isEmpty()) {
                var first = node.get(0);
                return first.isTextual() ? first.asText() : first.path("url").asText(null);
            }
        } catch (Exception ignored) {
            // A malformed list just means no photo on the card.
        }
        return null;
    }
}
