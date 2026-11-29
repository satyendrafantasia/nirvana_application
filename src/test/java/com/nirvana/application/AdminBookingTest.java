package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.security.UserPrincipal;
import com.nirvana.application.service.impl.SpaSearchService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * Admins see every booking on the platform, open one, act on it through the spa's own desk
 * actions, and refund it. Guests save spas, and search can cap the starting price.
 */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class AdminBookingTest {
    private static final ThreadLocal<String> rateLimitPrefix =
            ThreadLocal.withInitial(() -> "admin-booking-test:" + UUID.randomUUID() + ":");

    @AfterEach void releaseRateLimitPrefix() { rateLimitPrefix.remove(); }

    @TestConfiguration(proxyBeanMethods = false)
    static class RateLimitFixture {
        @Bean @Primary
        com.nirvana.application.security.RateLimitService adminBookingTestRateLimits(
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

    static final ZoneId ZONE = ZoneId.of("Europe/London");
    static final String SCHEDULE = "/api/owner/spas/1/schedule";
    static final long SPA = 1, OWNER = 2, GUEST = 3, ADMIN = 1;

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;
    @Autowired SpaSearchService search;

    long booking;
    String reference;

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

    Authentication admin() { return as(ADMIN, "ROLE_PLATFORM_ADMIN"); }

    @BeforeEach void aBooking() throws Exception {
        LocalDate day = BookingTestDates.nextOpenDay(ZONE);
        var owner = as(OWNER, "ROLE_SPA_OWNER");
        assertEquals(200, call(put(SCHEDULE + "/therapists/1/days/" + day), owner, Map.of("intervals", List.of(Map.of("kind", "WORK",
                "start", day.atTime(9, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(18, 0).atZone(ZONE).toOffsetDateTime().toString())))).status());
        var room = call(post(SCHEDULE + "/rooms"), owner, Map.of("name", "Admin room", "active", true));
        var slot = call(post(SCHEDULE + "/slots"), owner, Map.of("roomId", room.body().get("id").asLong(), "serviceId", 1,
                "start", day.atTime(14, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(15, 0).atZone(ZONE).toOffsetDateTime().toString(), "capacity", 1));
        assertEquals(200, slot.status(), () -> String.valueOf(slot.body()));
        var booked = call(post("/api/bookings"), as(GUEST, "ROLE_USER"),
                Map.of("slotId", slot.body().get("id").asLong(), "spaId", SPA, "serviceId", 1, "guests", 1, "paymentMode", "OFFLINE"));
        assertEquals(2, booked.status() / 100, () -> String.valueOf(booked.body()));
        booking = booked.body().get("bookingId").asLong();
        em.flush();
        reference = jdbc.queryForObject("SELECT booking_reference FROM booking WHERE id=?", String.class, booking);
    }

    List<Long> ids(JsonNode page) {
        List<Long> out = new ArrayList<>();
        page.get("items").forEach(i -> out.add(i.get("id").asLong()));
        return out;
    }

    @Test void onlyAdminsSeeEveryBooking() throws Exception {
        assertEquals(403, call(get("/api/admin/bookings"), as(OWNER, "ROLE_SPA_OWNER"), null).status());
        assertEquals(403, call(get("/api/admin/bookings/" + booking), as(GUEST, "ROLE_USER"), null).status());
        assertEquals(403, call(post("/api/admin/bookings/" + booking + "/refund"), as(OWNER, "ROLE_SPA_OWNER"),
                Map.of("reason", "x")).status());
    }

    @Test void findsABookingByReferenceSpaOrStatusAndListsSpasToLookInto() throws Exception {
        for (String q : List.of(reference, reference.toLowerCase(), String.valueOf(booking))) {
            var found = call(get("/api/admin/bookings").param("q", q), admin(), null);
            assertEquals(200, found.status(), () -> String.valueOf(found.body()));
            assertTrue(ids(found.body()).contains(booking), q);
        }
        var bySpa = call(get("/api/admin/bookings").param("spaId", "1").param("status", "CONFIRMED"), admin(), null);
        assertTrue(ids(bySpa.body()).contains(booking));
        var elsewhere = call(get("/api/admin/bookings").param("spaId", "999999"), admin(), null);
        assertEquals(0, elsewhere.body().get("total").asLong());
        assertEquals(400, call(get("/api/admin/bookings").param("status", "BOGUS"), admin(), null).status());

        var row = call(get("/api/admin/bookings").param("q", reference), admin(), null).body().get("items").get(0);
        assertEquals(1, row.get("spaId").asLong());
        assertNotNull(row.get("spaName").asText(null));
        assertTrue(row.get("startTs").asText().contains("T"), "an ISO time with its offset");

        var spas = call(get("/api/admin/bookings/spas"), admin(), null);
        assertEquals(200, spas.status());
        JsonNode one = null;
        for (JsonNode s : spas.body()) if (s.get("id").asLong() == SPA) one = s;
        assertNotNull(one, "spa 1 is listed");
        assertTrue(one.get("bookings").asLong() >= 1);
    }

    @Test void anAdminOpensABookingAndCancelsItLikeTheSpaWould() throws Exception {
        var detail = call(get("/api/admin/bookings/" + booking), admin(), null);
        assertEquals(200, detail.status(), () -> String.valueOf(detail.body()));
        List<String> actions = json.convertValue(detail.body().get("actions"), List.class);
        assertTrue(actions.containsAll(List.of("move", "cancel")), actions.toString());
        assertFalse(actions.contains("arrive"), "check-in opens two hours before");
        assertFalse(actions.contains("refund"), "nothing paid online yet");
        assertFalse(actions.contains("complete"), "the appointment hasn't started");
        assertEquals(0, detail.body().get("refundableCents").asInt());

        var none = call(post("/api/admin/bookings/" + booking + "/refund"), admin(), Map.of("reason", "Goodwill"));
        assertEquals(409, none.status());
        assertTrue(none.body().get("message").asText().contains("Nothing was paid online"));

        var cancelled = call(post("/api/owner/spas/1/bookings/" + booking + "/cancel"), admin(), Map.of("reason", "Spa closed for repairs"));
        assertEquals(200, cancelled.status(), () -> String.valueOf(cancelled.body()));
        em.flush();
        em.clear();
        var after = call(get("/api/admin/bookings/" + booking), admin(), null);
        assertEquals("CANCELLED", after.body().get("status").asText());
        assertFalse(json.convertValue(after.body().get("actions"), List.class).contains("cancel"));
    }

    @Test void anAdminRefundsPartOfAPaymentAsAVoucherAndCantRefundMoreThanWasPaid() throws Exception {
        jdbc.update("""
                INSERT INTO payment (created_at, updated_at, amount_cents, currency, fee_cents, gateway, payment_status,
                                     refunded_cents, total_price, transaction_id, booking_id, version, captured_at)
                VALUES (UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), 50000, 'INR', 0, 'MANUAL', 'CAPTURED', 0, 500.00, ?, ?, 0, UTC_TIMESTAMP(6))""",
                "test-" + UUID.randomUUID(), booking);
        em.clear();
        var detail = call(get("/api/admin/bookings/" + booking), admin(), null);
        assertEquals(50000, detail.body().get("refundableCents").asInt());
        assertTrue(json.convertValue(detail.body().get("actions"), List.class).contains("refund"));

        assertEquals(400, call(post("/api/admin/bookings/" + booking + "/refund"), admin(), Map.of("amountCents", 20000)).status(),
                "a reason is required");
        assertEquals(400, call(post("/api/admin/bookings/" + booking + "/refund"), admin(),
                Map.of("amountCents", 60000, "reason", "Too much", "voucher", true)).status());

        var refunded = call(post("/api/admin/bookings/" + booking + "/refund"), admin(),
                Map.of("amountCents", 20000, "reason", "Therapist arrived late", "voucher", true));
        assertEquals(200, refunded.status(), () -> String.valueOf(refunded.body()));
        JsonNode refund = refunded.body().get("refunds").get(0);
        assertEquals(20000, refund.get("amountCents").asInt());
        assertEquals("COMPLETED", refund.get("status").asText());
        assertNotNull(refund.get("voucherCode").asText(null));
        assertEquals(30000, refunded.body().get("refundableCents").asInt());
        Integer logged = jdbc.queryForObject("SELECT COUNT(*) FROM admin_action_log WHERE entity_type='REFUND' AND reason='Therapist arrived late'", Integer.class);
        assertTrue(logged >= 1);
    }

    @Test void guestsSaveSpasAndSearchCapsTheStartingPrice() throws Exception {
        var guest = as(GUEST, "ROLE_USER");
        jdbc.update("DELETE FROM user_favorite_spa WHERE user_id=?", GUEST);
        assertEquals(401 / 100, call(get("/api/me/favourites"), null, null).status() / 100);
        assertEquals(200, call(put("/api/me/favourites/1"), guest, null).status());
        assertEquals(200, call(put("/api/me/favourites/1"), guest, null).status(), "saving twice is fine");
        assertEquals(List.of(1L), json.convertValue(call(get("/api/me/favourites/ids"), guest, null).body(),
                json.getTypeFactory().constructCollectionType(List.class, Long.class)));
        var saved = call(get("/api/me/favourites"), guest, null).body();
        assertEquals(1, saved.size());
        assertEquals(1, saved.get(0).get("spaId").asLong());
        assertEquals(404, call(put("/api/me/favourites/999999"), guest, null).status());
        assertEquals(200, call(delete("/api/me/favourites/1"), guest, null).status());
        assertEquals(0, call(get("/api/me/favourites"), guest, null).body().size());

        Integer cheapest = jdbc.queryForObject("""
                SELECT MIN(COALESCE(price_cents, base_price_cents)) FROM service
                 WHERE spa_id=1 AND is_active=1 AND is_visible_on_marketplace=1""", Integer.class);
        assertNotNull(cheapest);
        jdbc.update("UPDATE spa SET is_active=1, is_verified=1, kyc_status='APPROVED' WHERE id=1");
        em.clear();
        String name = jdbc.queryForObject("SELECT name FROM spa WHERE id=1", String.class);
        var within = search.searchSpas(null, null, null, null, name, null, null, null, null, null, null, null, null,
                null, null, null, "featured", 0, 10, cheapest);
        var below = search.searchSpas(null, null, null, null, name, null, null, null, null, null, null, null, null,
                null, null, null, "featured", 0, 10, cheapest - 1);
        var uncapped = search.searchSpas(null, null, null, null, name, null, null, null, null, null, null, null, null,
                null, null, null, "featured", 0, 10, null);
        boolean listed = uncapped.content().stream().anyMatch(s -> s.id() == 1L);
        assertTrue(listed, "spa 1 is searchable");
        assertTrue(within.content().stream().anyMatch(s -> s.id() == 1L), "the cap includes the cheapest treatment");
        assertTrue(below.content().stream().noneMatch(s -> s.id() == 1L), "a lower cap leaves the spa out");
    }
}
