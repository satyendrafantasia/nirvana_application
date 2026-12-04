package com.nirvana.application.controller;

import com.nirvana.application.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * What the new owner of a spa imported from Google Maps should do first: the spa went live with a
 * starter menu, placeholder therapists and standard hours that are ours, not theirs. Steps we can
 * see are ticked from the data; hours and payment modes have sensible defaults, so the owner ticks
 * those once they have checked them.
 */
@RestController
@RequestMapping("/api/owner/spas/{spaId}/claim-checklist")
@PreAuthorize("@staffAccess.staff()")
@RequiredArgsConstructor
public class ClaimChecklistController {
    static final List<String> MANUAL = List.of("hours", "paymentModes");

    private final JdbcTemplate jdbc;

    @GetMapping
    public ResponseEntity<Map<String, Object>> checklist(@PathVariable long spaId) {
        var approved = approvedAt(spaId);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("eligible", approved != null);
        if (approved != null) {
            Map<String, Boolean> steps = new LinkedHashMap<>();
            steps.put("menu", yes("""
                    SELECT EXISTS(SELECT 1 FROM service WHERE spa_id=? AND is_active=1)
                       AND NOT EXISTS(SELECT 1 FROM service WHERE spa_id=? AND is_active=1 AND updated_at<=?)""", spaId, spaId, approved));
            steps.put("therapists", yes("""
                    SELECT NOT EXISTS(SELECT 1 FROM therapist WHERE spa_id=? AND is_active=1 AND name REGEXP '^Therapist [0-9]+$')""", spaId));
            steps.put("hours", ticked(spaId, "hours"));
            steps.put("photos", yes("SELECT EXISTS(SELECT 1 FROM media_asset WHERE spa_id=?)", spaId));
            steps.put("paymentModes", ticked(spaId, "paymentModes"));
            steps.put("payouts", yes("SELECT EXISTS(SELECT 1 FROM spa_payout_account WHERE spa_id=?)", spaId));
            steps.put("notifications", yes("SELECT EXISTS(SELECT 1 FROM staff_push_subscription WHERE spa_id=? AND user_id=?)",
                    spaId, SecurityUtils.getCurrentUserId()));
            body.put("steps", steps);
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }

    /** The owner has checked a step with a working default (hours, payment modes). Flat keys: JSON_SET adds no parents. */
    @PostMapping("/{step}")
    public Map<String, Object> tick(@PathVariable long spaId, @PathVariable String step) {
        if (!MANUAL.contains(step)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "That step is ticked automatically.");
        if (approvedAt(spaId) == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Spa not found.");
        jdbc.update("""
                UPDATE spa SET meta=JSON_SET(COALESCE(meta, JSON_OBJECT()), CONCAT('$.claimChecklist_', ?), UTC_TIMESTAMP(6))
                WHERE id=?""", step, spaId);
        return Map.of("step", step, "done", true);
    }

    /** When this user's claim of the imported spa was approved, or null if it is not theirs that way. */
    private java.sql.Timestamp approvedAt(long spaId) {
        var rows = jdbc.queryForList("""
                SELECT c.reviewed_at FROM spa_listing_claim c
                JOIN spa s ON s.id=c.spa_id AND s.google_place_id=c.google_place_id
                JOIN spa_manager m ON m.id=s.spa_manager_id AND m.user_id=c.user_id
                WHERE c.status='APPROVED' AND c.existing_inventory=1 AND s.id=? AND m.user_id=?
                ORDER BY c.reviewed_at DESC LIMIT 1""", java.sql.Timestamp.class, spaId, SecurityUtils.getCurrentUserId());
        return rows.isEmpty() ? null : rows.get(0);
    }

    private boolean ticked(long spaId, String step) {
        return yes("SELECT JSON_EXTRACT(meta, CONCAT('$.claimChecklist_', ?)) IS NOT NULL FROM spa WHERE id=?", step, spaId);
    }

    private boolean yes(String sql, Object... args) {
        Object value = jdbc.queryForObject(sql, Object.class, args);
        return Boolean.TRUE.equals(value) || (value instanceof Number n && n.intValue() != 0);
    }
}
