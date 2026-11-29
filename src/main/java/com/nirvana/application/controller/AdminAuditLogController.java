package com.nirvana.application.controller;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Who changed what, newest first: every entry the admin action log holds, filterable. */
@RestController
@RequestMapping("/api/admin/audit-log")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.admin()")
public class AdminAuditLogController {

    private final NamedParameterJdbcTemplate db;

    @GetMapping
    public Map<String, Object> list(@RequestParam(required = false) String entity,
                                    @RequestParam(required = false) Long entityId,
                                    @RequestParam(required = false) String actor,
                                    @RequestParam(defaultValue = "0") int page) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        var args = new MapSqlParameterSource();
        if (entity != null && !entity.isBlank()) {
            where.append(" AND UPPER(h.entity_type) = :entity");
            args.addValue("entity", entity.strip().toUpperCase(Locale.ROOT));
        }
        if (entityId != null) { where.append(" AND h.entity_id = :eid"); args.addValue("eid", entityId); }
        if (actor != null && !actor.isBlank()) {
            String a = actor.strip();
            if (a.matches("\\d{1,18}")) { where.append(" AND h.actor_user_id = :aid"); args.addValue("aid", Long.parseLong(a)); }
            else {
                where.append(" AND (LOWER(u.name) LIKE :actor OR LOWER(u.email) LIKE :actor OR LOWER(u.username) LIKE :actor)");
                args.addValue("actor", "%" + a.toLowerCase(Locale.ROOT).replace("%", "") + "%");
            }
        }
        String from = " FROM admin_action_log h LEFT JOIN app_user u ON u.id = h.actor_user_id";
        Long total = db.queryForObject("SELECT COUNT(*)" + from + where, args, Long.class);
        args.addValue("offset", Math.max(page, 0) * 50);
        List<Map<String, Object>> items = db.queryForList("""
                SELECT h.id, h.created_at AS at, h.action_type AS action, h.entity_type AS entity, h.entity_id AS entityId,
                       h.actor_user_id AS actorId, COALESCE(NULLIF(TRIM(u.name), ''), u.username) AS actor,
                       h.reason, h.before_state AS beforeState, h.after_state AS afterState""" + from + where
                + " ORDER BY h.id DESC LIMIT 50 OFFSET :offset", args);
        List<String> entities = db.queryForList("SELECT DISTINCT UPPER(entity_type) FROM admin_action_log ORDER BY 1",
                new MapSqlParameterSource(), String.class);
        long t = total == null ? 0 : total;
        return Map.of("items", items, "total", t, "page", Math.max(page, 0), "pages", (t + 49) / 50, "entities", entities);
    }
}
