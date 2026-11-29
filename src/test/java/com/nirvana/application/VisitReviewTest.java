package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.repository.BookingRepository;
import com.nirvana.application.security.UserPrincipal;
import com.nirvana.application.service.impl.BookingLifecycleService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** After a visit the guest is asked once to rate it; the rating counts on the spa, and the spa can reply. */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class VisitReviewTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;
    @Autowired BookingLifecycleService lifecycle;
    @Autowired BookingRepository bookings;

    long booking, guest, spa, owner;
    final OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);

    // Booking limits are per customer and IP; keep these requests out of other suites' windows.
    private static final ThreadLocal<String> rateLimitPrefix =
            ThreadLocal.withInitial(() -> "review-test:" + UUID.randomUUID() + ":");

    @org.junit.jupiter.api.AfterEach void releaseRateLimitPrefix() { rateLimitPrefix.remove(); }

    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods = false)
    static class RateLimitFixture {
        @org.springframework.context.annotation.Bean @org.springframework.context.annotation.Primary
        com.nirvana.application.security.RateLimitService reviewTestRateLimits(
                com.nirvana.application.config.RateLimitingProperties properties,
                org.springframework.data.redis.core.StringRedisTemplate redis,
                io.micrometer.core.instrument.MeterRegistry metrics, com.nirvana.application.security.SharedRateWindow shared) {
            return new com.nirvana.application.security.RateLimitService(properties, redis, metrics, shared) {
                @Override public boolean isAllowedSensitive(String key, int maxRequests) {
                    return super.isAllowedSensitive(rateLimitPrefix.get() + key, maxRequests);
                }
                @Override public boolean isAllowed(String key, int maxRequests) {
                    return super.isAllowed(rateLimitPrefix.get() + key, maxRequests);
                }
            };
        }
    }

    static final java.time.ZoneId ZONE = java.time.ZoneId.of("Europe/London");
    static final String SCHEDULE = "/api/owner/spas/1/schedule";

    /** Spa 1 (owned by user 2) and guest 3, as in the booking lifecycle test. */
    @BeforeEach void aFinishedVisitWithoutAReview() throws Exception {
        spa = 1; owner = 2; guest = 3;
        java.time.LocalDate day = BookingTestDates.nextOpenDay(ZONE);
        var roster = call(put(SCHEDULE + "/therapists/1/days/" + day), as(owner, "ROLE_SPA_OWNER"), Map.of("intervals", List.of(Map.of("kind", "WORK",
                "start", day.atTime(9, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(18, 0).atZone(ZONE).toOffsetDateTime().toString()))));
        assertEquals(200, roster.status(), () -> String.valueOf(roster.body()));
        var room = call(post(SCHEDULE + "/rooms"), as(owner, "ROLE_SPA_OWNER"), Map.of("name", "Review room", "active", true));
        assertEquals(200, room.status(), () -> String.valueOf(room.body()));
        var slot = call(post(SCHEDULE + "/slots"), as(owner, "ROLE_SPA_OWNER"), Map.of("roomId", room.body().get("id").asLong(), "serviceId", 1,
                "start", day.atTime(11, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(12, 0).atZone(ZONE).toOffsetDateTime().toString(), "capacity", 1));
        assertEquals(200, slot.status(), () -> String.valueOf(slot.body()));
        var booked = call(post("/api/bookings"), as(guest, "ROLE_USER"),
                Map.of("slotId", slot.body().get("id").asLong(), "spaId", 1, "serviceId", 1, "guests", 1, "paymentMode", "OFFLINE"));
        assertEquals(2, booked.status() / 100, () -> String.valueOf(booked.body()));
        booking = booked.body().get("bookingId").asLong();
        em.flush();
        finish(booking, now.minusHours(3));
        jdbc.update("UPDATE app_user SET email=?, name='Asha Rao', last_name=NULL WHERE id=?",
                "guest-" + UUID.randomUUID() + "@example.test", guest);
        em.clear();
    }

    /** Through the entity, so the time is stored the way the app stores it (UTC). */
    void finish(long id, OffsetDateTime at) {
        em.flush();
        em.clear();
        var b = bookings.findById(id).orElseThrow();
        b.setStatus(com.nirvana.application.model.enums.BookingStatus.COMPLETED);
        b.setCompletedAt(at);
        b.setReviewRequestedAt(null);
        bookings.saveAndFlush(b);
        em.clear();
    }

    static Authentication as(long id, String role) {
        var p = new UserPrincipal(id, "u" + id, "u" + id + "@example.test", "", true, List.of(new SimpleGrantedAuthority(role)));
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    record Res(int status, JsonNode body) {}

    Res call(MockHttpServletRequestBuilder req, Authentication who, Object body) throws Exception {
        if (who != null) req = req.with(authentication(who));
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsBytes(body));
        var r = mvc.perform(req).andReturn().getResponse();
        String text = r.getContentAsString();
        return new Res(r.getStatus(), text.isBlank() ? null : json.readTree(text));
    }

    int requests() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM notification_log WHERE template_code='REVIEW_REQUEST' AND user_id=?", Integer.class, guest);
    }

    @Test void theGuestIsAskedOnceAfterTheVisitAndNotOnceTheyHaveRated() {
        assertFalse(bookings.findReviewRequestDueIds(now.minusDays(7), now.minusHours(4)).contains(booking), "too soon after the visit");
        assertTrue(bookings.findReviewRequestDueIds(now.minusDays(7), now.minusHours(2)).contains(booking));
        int before = requests();
        assertTrue(lifecycle.sendReviewRequest(booking));
        assertEquals(before + 1, requests());
        String subject = jdbc.queryForObject("SELECT title FROM notification_log WHERE template_code='REVIEW_REQUEST' AND user_id=? ORDER BY id DESC LIMIT 1",
                String.class, guest);
        assertTrue(subject.startsWith("How was your visit to "), subject);
        var mail = com.nirvana.application.service.impl.BookingEmailContent.customerReviewRequest(
                bookings.findById(booking).orElseThrow(), "https://nirvana.example/me/bookings?review=" + booking);
        assertTrue(mail.html().contains("href=\"https://nirvana.example/me/bookings?review=" + booking + "\""), mail.html());

        em.clear();
        assertFalse(lifecycle.sendReviewRequest(booking), "never asked twice");
        assertEquals(before + 1, requests());
        assertFalse(bookings.findReviewRequestDueIds(now.minusDays(7), now).contains(booking));

        finish(booking, now.minusDays(8));
        assertFalse(bookings.findReviewRequestDueIds(now.minusDays(7), now).contains(booking), "too long ago to ask");
    }

    @Test void aRatingCountsOnTheSpaAndTheSpaCanReplyPublicly() throws Exception {
        var rated = call(post("/api/reviews"), as(guest, "ROLE_USER"), Map.of("bookingId", booking, "rating", 4, "text", "  Calm and on time.  "));
        assertEquals(200, rated.status(), () -> String.valueOf(rated.body()));
        long review = rated.body().get("id").asLong();
        assertEquals("Calm and on time.", rated.body().get("text").asText());
        assertEquals("Asha R.", rated.body().get("reviewerName").asText());

        var again = call(post("/api/reviews"), as(guest, "ROLE_USER"), Map.of("bookingId", booking, "rating", 5));
        assertEquals(409, again.status());
        assertEquals("You've already rated this visit.", again.body().get("message").asText());

        em.flush();
        Map<String, Object> agg = jdbc.queryForMap("SELECT AVG(rating) a, COUNT(*) n FROM review WHERE spa_id=? AND is_visible=1", spa);
        Map<String, Object> shown = jdbc.queryForMap("SELECT rating_avg, rating_count FROM spa WHERE id=?", spa);
        assertEquals(((Number) agg.get("n")).intValue(), ((Number) shown.get("rating_count")).intValue());
        assertEquals(((Number) agg.get("a")).doubleValue(), ((Number) shown.get("rating_avg")).doubleValue(), 0.01);

        assertFalse(lifecycle.sendReviewRequest(booking), "already rated: no email");
        assertFalse(bookings.findReviewRequestDueIds(now.minusDays(7), now).contains(booking));

        String reply = "/api/owner/spas/" + spa + "/reviews/" + review + "/reply";
        assertEquals(403, call(put(reply), as(guest, "ROLE_USER"), Map.of("text", "Hi")).status());
        assertEquals(403, call(put(reply), as(999_999, "ROLE_SPA_OWNER"), Map.of("text", "Hi")).status());
        var answered = call(put(reply), as(owner, "ROLE_SPA_OWNER"), Map.of("text", "Thank you, see you soon!"));
        assertEquals(200, answered.status(), () -> String.valueOf(answered.body()));

        var owners = call(get("/api/owner/spas/" + spa + "/reviews"), as(owner, "ROLE_SPA_OWNER"), null);
        assertEquals(200, owners.status());
        assertTrue(owners.body().toString().contains("Thank you, see you soon!"));

        var pub = call(get("/api/spas/" + spa + "/reviews").param("size", "100"), null, null);
        JsonNode mine = null;
        for (JsonNode r : pub.body().get("page").get("content")) if (r.get("id").asLong() == review) mine = r;
        assertNotNull(mine);
        assertEquals("Thank you, see you soon!", mine.get("replyText").asText());
        assertEquals("Asha R.", mine.get("reviewerName").asText());
        assertTrue(mine.get("userId").isNull() && mine.get("bookingId").isNull(), "the public list doesn't say who or which booking");

        assertEquals(200, call(put(reply), as(owner, "ROLE_SPA_OWNER"), Map.of("text", " ")).status());
        em.flush();
        assertNull(jdbc.queryForObject("SELECT reply_text FROM review WHERE id=?", String.class, review), "a blank reply removes it");
    }

    @Test void onlyAFinishedVisitCanBeRated() throws Exception {
        jdbc.update("UPDATE booking SET status='CONFIRMED' WHERE id=?", booking);
        em.clear();
        var early = call(post("/api/reviews"), as(guest, "ROLE_USER"), Map.of("bookingId", booking, "rating", 5));
        assertEquals(409, early.status());
        assertTrue(early.body().get("message").asText().contains("marked it as completed"));
        assertEquals(404, call(post("/api/reviews"), as(owner, "ROLE_USER"), Map.of("bookingId", booking, "rating", 1)).status());
    }
}
