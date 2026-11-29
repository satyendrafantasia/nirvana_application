package com.nirvana.application.controller;

import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.AuditTrailService;
import com.nirvana.application.service.ReviewService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Guests report a review they think breaks the rules; support hides or restores reviews.
 * A hidden review leaves the spa page and the spa's rating, and the change is logged.
 */
@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class ReviewModerationController {

    private final NamedParameterJdbcTemplate db;
    private final ReviewService reviews;
    private final AuditTrailService audit;

    public record Report(@Size(max = 300) String reason) {}

    /** One report per guest per review; a second report from the same guest changes nothing. */
    @PostMapping("/reviews/{id}/report")
    @PreAuthorize("isAuthenticated()")
    @Transactional
    public Map<String, Object> report(@PathVariable long id, @Valid @RequestBody(required = false) Report body) {
        Long user = SecurityUtils.getCurrentUserId();
        List<Long> owners = db.queryForList("SELECT user_id FROM review WHERE id = :id AND is_visible = 1", Map.of("id", id), Long.class);
        if (owners.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found");
        if (owners.get(0).equals(user)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "You can't report your own review.");
        var args = new MapSqlParameterSource("id", id).addValue("u", user)
                .addValue("reason", body == null || body.reason() == null || body.reason().isBlank() ? null : body.reason().strip());
        int added = db.update("INSERT IGNORE INTO review_report (review_id, user_id, reason, created_at) VALUES (:id, :u, :reason, UTC_TIMESTAMP(6))", args);
        if (added > 0) db.update("UPDATE review SET reported_count = reported_count + 1 WHERE id = :id", args);
        return Map.of("reported", true);
    }

    /** Reviews to look at: REPORTED (newest reports first), HIDDEN, or ALL; {@code q} matches spa name or text. */
    @GetMapping("/admin/reviews")
    @PreAuthorize("@staffAccess.support()")
    public Map<String, Object> list(@RequestParam(defaultValue = "REPORTED") String filter,
                                    @RequestParam(required = false) String q,
                                    @RequestParam(defaultValue = "0") int page) {
        String f = filter.strip().toUpperCase(Locale.ROOT);
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        switch (f) {
            case "REPORTED" -> where.append(" AND r.reported_count > 0 AND r.is_visible = 1");
            case "HIDDEN" -> where.append(" AND r.is_visible = 0");
            case "ALL" -> { }
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Filter is REPORTED, HIDDEN or ALL.");
        }
        var args = new MapSqlParameterSource();
        if (q != null && !q.isBlank()) {
            where.append(" AND (LOWER(s.name) LIKE :q OR LOWER(r.text) LIKE :q OR LOWER(r.title) LIKE :q)");
            args.addValue("q", "%" + q.strip().toLowerCase(Locale.ROOT).replace("%", "") + "%");
        }
        String from = " FROM review r JOIN spa s ON s.id = r.spa_id LEFT JOIN app_user u ON u.id = r.user_id";
        Long total = db.queryForObject("SELECT COUNT(*)" + from + where, args, Long.class);
        args.addValue("offset", Math.max(page, 0) * 25);
        List<Map<String, Object>> items = db.queryForList("""
                SELECT r.id, r.spa_id AS spaId, s.name AS spaName, r.booking_id AS bookingId, r.user_id AS userId,
                       COALESCE(NULLIF(TRIM(u.name), ''), u.username) AS guest,
                       r.rating, r.title, r.text, r.reply_text AS replyText, r.is_visible AS visible,
                       r.reported_count AS reports, r.created_at AS createdAt,
                       r.moderation_reason AS moderationReason, r.moderated_at AS moderatedAt,
                       (SELECT GROUP_CONCAT(rr.reason SEPARATOR ' | ') FROM review_report rr
                         WHERE rr.review_id = r.id AND rr.reason IS NOT NULL) AS reportReasons""" + from + where
                + " ORDER BY r.reported_count DESC, r.id DESC LIMIT 25 OFFSET :offset", args);
        long t = total == null ? 0 : total;
        return Map.of("items", items, "total", t, "page", Math.max(page, 0), "pages", (t + 24) / 25);
    }

    public record Decision(boolean visible, @NotBlank @Size(max = 500) String reason) {}

    /** Hides or restores a review. Restoring clears its reports, since someone has now looked at it. */
    @PutMapping("/admin/reviews/{id}/visibility")
    @PreAuthorize("@staffAccess.support()")
    @Transactional
    public Map<String, Object> decide(@PathVariable long id, @Valid @RequestBody Decision d) {
        List<Long> spa = db.queryForList("SELECT spa_id FROM review WHERE id = :id FOR UPDATE", Map.of("id", id), Long.class);
        if (spa.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found");
        var args = new MapSqlParameterSource("id", id).addValue("v", d.visible()).addValue("reason", d.reason().strip())
                .addValue("by", SecurityUtils.getCurrentUserId());
        db.update("""
                UPDATE review SET is_visible = :v, moderation_reason = :reason, moderated_by = :by, moderated_at = UTC_TIMESTAMP(6),
                       reported_count = CASE WHEN :v THEN 0 ELSE reported_count END
                 WHERE id = :id""", args);
        if (d.visible()) db.update("DELETE FROM review_report WHERE review_id = :id", args);
        reviews.refreshSpaRating(spa.get(0));
        audit.record(AdminActionType.STATUS_CHANGE, "REVIEW", id, SecurityUtils.getCurrentUserId(), null,
                Map.of("visible", d.visible()), d.reason().strip());
        return Map.of("id", id, "visible", d.visible());
    }
}
