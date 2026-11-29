package com.nirvana.application.controller;

import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.AuditTrailService;
import com.nirvana.application.service.NotificationService;
import jakarta.annotation.PreDestroy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.HtmlUtils;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * An email from the platform team to every live spa, or every live spa in one city: a policy
 * change, a holiday notice, a new feature. Sent in the background; the admin log records the result.
 */
@RestController
@RequestMapping("/api/admin/broadcasts")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.admin()")
@Slf4j
public class AdminBroadcastController {

    static final int MAX_RECIPIENTS = 2000;

    private final NamedParameterJdbcTemplate db;
    private final NotificationService notifications;
    private final AuditTrailService audit;
    private final org.springframework.transaction.PlatformTransactionManager transactions;
    private final ExecutorService sender = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "spa-broadcast");
        t.setDaemon(true);
        return t;
    });

    @PreDestroy
    void stop() { sender.shutdown(); }

    /** The spa's own email, or its owner's account email; one message per address. */
    List<String> recipients(String city) {
        var args = new MapSqlParameterSource("city", city == null || city.isBlank() ? null : city.strip());
        return db.queryForList("""
                SELECT DISTINCT LOWER(TRIM(COALESCE(NULLIF(TRIM(s.email), ''), u.email))) AS email
                  FROM spa s LEFT JOIN spa_manager m ON m.id = s.spa_manager_id LEFT JOIN app_user u ON u.id = m.user_id
                 WHERE s.is_active = 1 AND s.is_verified = 1
                   AND (:city IS NULL OR LOWER(s.city) = LOWER(:city))
                   AND COALESCE(NULLIF(TRIM(s.email), ''), u.email) LIKE '%@%.%'""", args, String.class)
                .stream().filter(e -> e != null && !e.endsWith("@example.com") && !e.endsWith(".test")).toList();
    }

    @GetMapping("/recipients")
    public Map<String, Object> count(@RequestParam(required = false) String city) {
        return Map.of("count", recipients(city).size(), "max", MAX_RECIPIENTS);
    }

    public record Broadcast(@NotBlank @Size(max = 150) String subject, @NotBlank @Size(max = 5000) String message,
                            @Size(max = 100) String city) {}

    @PostMapping
    public Map<String, Object> send(@Valid @RequestBody Broadcast b) {
        List<String> to = recipients(b.city());
        if (to.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No live spa with an email address matches.");
        if (to.size() > MAX_RECIPIENTS)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "That's " + to.size() + " spas; send to one city at a time (up to " + MAX_RECIPIENTS + ").");
        String subject = b.subject().replaceAll("[\\r\\n]+", " ").strip();
        // Plain text in, paragraphs out; nothing the admin types is treated as HTML.
        StringBuilder html = new StringBuilder();
        for (String para : b.message().strip().split("\\R\\s*\\R")) html.append("<p>").append(HtmlUtils.htmlEscape(para).replaceAll("\\R", "<br>")).append("</p>");
        html.append("<p>— The Nirvana team</p>");
        Long admin = SecurityUtils.getCurrentUserId();
        String where = b.city() == null || b.city().isBlank() ? "all cities" : b.city().strip();
        sender.submit(() -> {
            int sent = 0, failed = 0;
            for (String email : to) {
                try {
                    notifications.sendSpaBroadcast(email, subject, html.toString());
                    sent++;
                } catch (RuntimeException e) {
                    failed++;
                }
            }
            try {
                int ok = sent, bad = failed;
                new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(tx ->
                        audit.record(AdminActionType.OTHER, "SPA_BROADCAST", 0L, admin, null,
                                Map.of("subject", subject, "audience", where, "sent", ok, "failed", bad), "Broadcast to spas in " + where));
            } catch (RuntimeException e) {
                log.warn("Could not log spa broadcast: {}", e.getClass().getSimpleName());
            }
            log.info("Spa broadcast to {}: {} sent, {} failed", where, sent, failed);
        });
        return Map.of("queued", to.size(), "audience", where);
    }
}
