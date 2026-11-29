package com.nirvana.application.controller;

import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.AuditTrailService;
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
import java.util.Map;

/**
 * Taking a spa off the site for a while (complaints, unpaid dues, a closure) and putting it back.
 * Existing appointments stay as they are; the spa simply stops appearing and taking new bookings.
 */
@RestController
@RequestMapping("/api/admin/spa-status")
@RequiredArgsConstructor
public class AdminSpaStatusController {

    private final NamedParameterJdbcTemplate db;
    private final AuditTrailService audit;

    /**
     * Spas for the admin screens: by name, city or ID, optionally only those waiting for KYC review
     * ({@code kyc=WAITING}) or by KYC status.
     */
    @GetMapping
    @PreAuthorize("@staffAccess.ops()")
    public List<Map<String, Object>> directory(@RequestParam(required = false) String q, @RequestParam(required = false) String kyc) {
        var args = new MapSqlParameterSource();
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        if (q != null && !q.isBlank()) {
            String t = q.strip();
            where.append(" AND (LOWER(s.name) LIKE :q OR LOWER(s.city) LIKE :q").append(t.matches("\\d{1,18}") ? " OR s.id = :id" : "").append(")");
            args.addValue("q", "%" + t.toLowerCase(java.util.Locale.ROOT).replace("%", "") + "%");
            if (t.matches("\\d{1,18}")) args.addValue("id", Long.parseLong(t));
        }
        if ("WAITING".equalsIgnoreCase(kyc)) where.append(" AND s.kyc_status = 'PENDING' AND s.kyc_requested_at IS NOT NULL");
        else if (kyc != null && !kyc.isBlank()) { where.append(" AND s.kyc_status = :kyc"); args.addValue("kyc", kyc.strip().toUpperCase(java.util.Locale.ROOT)); }
        return db.queryForList("""
                SELECT s.id, s.name, s.city, s.is_active AS active, s.is_verified AS verified, s.kyc_status AS kycStatus,
                       s.kyc_requested_at AS kycRequestedAt, s.kyc_rejected_reason AS kycRejectedReason,
                       s.suspended_at IS NOT NULL AS suspended, s.rating_avg AS rating, s.rating_count AS ratingCount,
                       COALESCE(s.meta LIKE '%"onboardedFromLead"%', FALSE) AS fromLead
                  FROM spa s""" + where + " ORDER BY s.kyc_requested_at IS NULL, s.kyc_requested_at, s.name LIMIT 100", args);
    }

    @GetMapping("/{id}")
    @PreAuthorize("@staffAccess.ops()")
    public Map<String, Object> status(@PathVariable long id) {
        List<Map<String, Object>> rows = db.queryForList("""
                SELECT s.id, s.name, s.city, s.is_active AS active, s.is_verified AS verified, s.kyc_status AS kycStatus,
                       s.suspended_at AS suspendedAt, s.suspension_reason AS suspensionReason,
                       COALESCE(NULLIF(TRIM(u.name), ''), u.username) AS suspendedBy,
                       (SELECT COUNT(*) FROM booking b WHERE b.spa_id = s.id AND b.status = 'CONFIRMED') AS openBookings
                  FROM spa s LEFT JOIN app_user u ON u.id = s.suspended_by WHERE s.id = :id""", Map.of("id", id));
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Spa not found");
        return rows.get(0);
    }

    public record Change(boolean suspended, @NotBlank @Size(max = 500) String reason) {}

    @PutMapping("/{id}")
    @PreAuthorize("@staffAccess.admin()")
    @Transactional
    public Map<String, Object> change(@PathVariable long id, @Valid @RequestBody Change c) {
        List<Map<String, Object>> rows = db.queryForList("SELECT is_active, suspended_at FROM spa WHERE id = :id FOR UPDATE", Map.of("id", id));
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Spa not found");
        boolean suspended = rows.get(0).get("suspended_at") != null;
        var args = new MapSqlParameterSource("id", id).addValue("reason", c.reason().strip()).addValue("by", SecurityUtils.getCurrentUserId());
        if (c.suspended()) {
            if (suspended) throw new ResponseStatusException(HttpStatus.CONFLICT, "This spa is already suspended.");
            db.update("""
                    UPDATE spa SET is_active = 0, suspended_at = UTC_TIMESTAMP(6), suspended_by = :by, suspension_reason = :reason,
                           updated_at = UTC_TIMESTAMP(6) WHERE id = :id""", args);
        } else {
            // Only a suspension is undone here; a spa turned off by KYC goes back through KYC.
            if (!suspended) throw new ResponseStatusException(HttpStatus.CONFLICT, "This spa isn't suspended.");
            db.update("""
                    UPDATE spa SET is_active = 1, suspended_at = NULL, suspended_by = NULL, suspension_reason = NULL,
                           updated_at = UTC_TIMESTAMP(6) WHERE id = :id""", args);
        }
        audit.record(AdminActionType.STATUS_CHANGE, "SPA", id, SecurityUtils.getCurrentUserId(),
                Map.of("suspended", suspended), Map.of("suspended", c.suspended()), c.reason().strip());
        return status(id);
    }
}
