package com.nirvana.application.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.model.Booking;
import com.nirvana.application.model.enums.BookingStatus;
import com.nirvana.application.security.UserPrincipal;
import com.nirvana.application.service.webpush.WebPushClient;
import com.nirvana.application.service.webpush.WebPushCrypto;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;

/**
 * Browser notifications (VAPID Web Push) for a spa's owner and front-desk staff: a new, moved or
 * cancelled booking, and check-ins, completions and no-shows recorded at the desk. Each browser
 * subscribes per spa; messages go through the booking alert outbox, one job per subscription, after
 * the booking change commits.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class StaffWebPush {
    public static final String AUDIENCE = "STAFF_WEBPUSH";
    /** Booking changes staff hear about, besides CONFIRMED, RESCHEDULED and CANCELLED. */
    public static final Set<String> STATUS_EVENTS = Set.of("ARRIVED", "COMPLETED", "NO_SHOW");
    private static final Duration TTL = Duration.ofHours(6);
    /** The push services browsers use. Anything else is refused, so the server never posts to arbitrary URLs. */
    private static final List<String> PUSH_HOSTS = List.of("fcm.googleapis.com", "android.googleapis.com",
            ".push.services.mozilla.com", "web.push.apple.com", ".notify.windows.com", ".push.apple.com");
    /** p is a staff_push_subscription row: its user still runs that spa as owner, manager or desk staff. */
    private static final String STILL_STAFF = """
            (EXISTS (SELECT 1 FROM spa s JOIN spa_manager m ON m.id=s.spa_manager_id WHERE s.id=p.spa_id AND m.user_id=p.user_id)
             OR EXISTS (SELECT 1 FROM spa_desk_staff d WHERE d.spa_id=p.spa_id AND d.user_id=p.user_id))
            """;

    private final JdbcTemplate db;
    private final WebPushClient client;
    private final ObjectMapper json;

    public record Subscription(String endpoint, String p256dh, String auth) {}

    /** Whether the user runs this spa (owner, manager or desk staff): only they can subscribe. */
    public boolean member(long spa, long user) {
        return Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM spa s JOIN spa_manager m ON m.id=s.spa_manager_id WHERE s.id=? AND m.user_id=?)
                    OR EXISTS(SELECT 1 FROM spa_desk_staff d WHERE d.spa_id=? AND d.user_id=?)
                """, Boolean.class, spa, user, spa, user));
    }

    /** What the browser needs to subscribe, and whether this browser (by endpoint) already is. */
    public Map<String, Object> status(long spa, long user, String endpoint) {
        requireMember(spa, user);
        boolean subscribed = endpoint != null && !endpoint.isBlank() && Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM staff_push_subscription WHERE endpoint_hash=SHA2(?,256) AND spa_id=? AND user_id=?)",
                Boolean.class, endpoint, spa, user));
        return Map.of("configured", client.configured(), "publicKey", client.publicKey(), "subscribed", subscribed);
    }

    public void subscribe(long spa, long user, Subscription s, String userAgent) {
        requireMember(spa, user);
        if (!client.configured()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Browser notifications are not set up yet");
        validate(s);
        String agent = userAgent == null ? null : userAgent.substring(0, Math.min(255, userAgent.length()));
        // A browser that signs in as someone else takes the subscription over: one person per endpoint and spa.
        db.update("""
                INSERT INTO staff_push_subscription(user_id,spa_id,endpoint,endpoint_hash,p256dh,auth,user_agent,created_at)
                VALUES(?,?,?,SHA2(?,256),?,?,?,UTC_TIMESTAMP(6))
                ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),p256dh=VALUES(p256dh),auth=VALUES(auth),user_agent=VALUES(user_agent)
                """, user, spa, s.endpoint(), s.endpoint(), s.p256dh(), s.auth(), agent);
    }

    /** Stops notifications to this browser: for one spa, or every spa when spa is null. */
    public void unsubscribe(Long spa, long user, String endpoint) {
        if (spa == null) db.update("DELETE FROM staff_push_subscription WHERE endpoint_hash=SHA2(?,256) AND user_id=?", endpoint, user);
        else db.update("DELETE FROM staff_push_subscription WHERE endpoint_hash=SHA2(?,256) AND spa_id=? AND user_id=?", endpoint, spa, user);
    }

    /** Sends a test notification to this browser only. */
    public void sendTest(long spa, long user, String endpoint) {
        requireMember(spa, user);
        var rows = db.queryForList("SELECT id,endpoint,p256dh,auth FROM staff_push_subscription WHERE endpoint_hash=SHA2(?,256) AND spa_id=? AND user_id=?",
                endpoint, spa, user);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Notifications are not enabled on this device");
        String spaName = db.queryForObject("SELECT name FROM spa WHERE id=?", String.class, spa);
        var payload = payload("Test notification", "Booking alerts for " + spaName + " will appear like this.",
                "nirvana-test-" + spa, "/owner/bookings?spa=" + spa, null, "TEST");
        switch (push(rows.get(0), payload, "normal")) {
            case GONE -> throw new ResponseStatusException(HttpStatus.GONE, "This browser's subscription has expired. Enable notifications again.");
            case FAILED -> throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "The browser's push service did not accept the notification. Try again.");
            case DELIVERED -> { }
        }
    }

    /**
     * Queues the event for every browser subscribed to the booking's spa, inside the booking's
     * transaction. Browsers of the person who made the change are left out.
     */
    public void enqueue(Booking b, String event) {
        if (!client.configured()) return;
        Long actor = currentUser();
        db.update("INSERT INTO booking_alert_job(booking_id,event_kind,audience,revision,device_id) "
                + "SELECT ?,?,'" + AUDIENCE + "',?,p.id FROM staff_push_subscription p WHERE p.spa_id=? AND p.user_id<>? AND " + STILL_STAFF
                + " ON DUPLICATE KEY UPDATE id=booking_alert_job.id",
                b.getId(), event, b.getNotificationRevision(), b.getSpa().getId(), actor == null ? -1L : actor);
    }

    /** Whether a queued event still describes the booking. */
    public static boolean current(Booking b, String event, int revision) {
        if (b == null) return false;
        if (STATUS_EVENTS.contains(event)) return true;
        boolean live = b.getStatus() == BookingStatus.CONFIRMED || b.getStatus() == BookingStatus.ARRIVED;
        return switch (event) {
            case "CANCELLED" -> b.getStatus() == BookingStatus.CANCELLED;
            case "CONFIRMED", "RESCHEDULED" -> live && revision == b.getNotificationRevision();
            default -> false;
        };
    }

    /**
     * Delivers one queued event to one browser. Returns false when there is nobody to tell any more
     * (unsubscribed, no longer on the spa's staff, or the push service says the browser is gone).
     * Throws when the push service fails, so the outbox retries.
     */
    public boolean deliver(long subscription, Booking b, String event) {
        var rows = db.queryForList("SELECT p.id,p.endpoint,p.p256dh,p.auth FROM staff_push_subscription p WHERE p.id=? AND p.spa_id=? AND "
                + STILL_STAFF, subscription, b.getSpa().getId());
        if (rows.isEmpty()) return false;
        var outcome = push(rows.get(0), bookingPayload(b, event), "CONFIRMED".equals(event) || "CANCELLED".equals(event) ? "high" : "normal");
        if (outcome == WebPushClient.Outcome.FAILED) throw new IllegalStateException("Push service did not accept the notification");
        return outcome == WebPushClient.Outcome.DELIVERED;
    }

    private WebPushClient.Outcome push(Map<String, Object> row, String payload, String urgency) {
        long id = ((Number) row.get("id")).longValue();
        String endpoint = (String) row.get("endpoint");
        if (!allowedEndpoint(endpoint)) {
            db.update("DELETE FROM staff_push_subscription WHERE id=?", id);
            return WebPushClient.Outcome.GONE;
        }
        var outcome = client.send(endpoint, (String) row.get("p256dh"), (String) row.get("auth"), payload, TTL, urgency);
        switch (outcome) {
            case GONE -> db.update("DELETE FROM staff_push_subscription WHERE id=?", id);
            case DELIVERED -> db.update("UPDATE staff_push_subscription SET last_used_at=UTC_TIMESTAMP(6) WHERE id=?", id);
            case FAILED -> log.warn("Web push to subscription {} failed", id);
        }
        return outcome;
    }

    String bookingPayload(Booking b, String event) {
        String title = switch (event) {
            case "CONFIRMED" -> "New booking";
            case "RESCHEDULED" -> "Booking moved";
            case "CANCELLED" -> "Booking cancelled";
            case "ARRIVED" -> "Guest checked in";
            case "COMPLETED" -> "Appointment completed";
            case "NO_SHOW" -> "Marked as a no-show";
            default -> "Booking updated";
        };
        String service = b.getService() != null ? b.getService().getName() + " · " : "";
        String body = service + SpaBookingAlerts.when(b.getStartTs(), b) + " · " + b.getSpa().getName()
                + " (" + b.getBookingReference() + ")";
        return payload(title, body, "nirvana-booking-" + b.getId(), bookingUrl(b), b.getId(), event);
    }

    /** The booking in the owner portal (front-desk staff use the same page): that day, filtered to its reference. */
    static String bookingUrl(Booking b) {
        LocalDate day = b.getStartTs().atZoneSameInstant(SpaBookingAlerts.zone(b.getSpa().getTimezone())).toLocalDate();
        return "/owner/bookings?spa=" + b.getSpa().getId() + "&period=CUSTOM&from=" + day + "&to=" + day
                + "&search=" + URLEncoder.encode(Objects.toString(b.getBookingReference(), ""), StandardCharsets.UTF_8);
    }

    private String payload(String title, String body, String tag, String url, Long booking, String event) {
        var data = new LinkedHashMap<String, Object>();
        data.put("title", title);
        data.put("body", body);
        data.put("tag", tag);
        data.put("url", url);
        if (booking != null) data.put("bookingId", booking);
        data.put("event", event);
        try {
            return json.writeValueAsString(data);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    public static boolean allowedEndpoint(String endpoint) {
        try {
            URI uri = URI.create(endpoint);
            if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getPort() != -1 || uri.getRawUserInfo() != null) return false;
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            return PUSH_HOSTS.stream().anyMatch(h -> h.startsWith(".") ? host.endsWith(h) : host.equals(h));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private void validate(Subscription s) {
        if (s == null || s.endpoint() == null || !allowedEndpoint(s.endpoint()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This browser's push service is not supported");
        try {
            WebPushCrypto.publicKey(WebPushCrypto.decodeBase64Url(s.p256dh()));
            if (WebPushCrypto.decodeBase64Url(s.auth()).length != 16) throw new IllegalArgumentException("auth");
        } catch (RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The browser sent invalid subscription keys");
        }
    }

    private void requireMember(long spa, long user) {
        if (!member(spa, user)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private static Long currentUser() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getPrincipal() instanceof UserPrincipal p ? p.getId() : null;
    }
}
