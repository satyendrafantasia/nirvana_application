package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.config.RazorpayProperties;
import com.nirvana.application.security.UserPrincipal;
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
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * What a spa owner controls on their own: how customers pay, their own discount codes, and refunds of online
 * payments. Front-desk staff, customers and other spas can't reach any of it.
 */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class OwnerSpaControlsTest {
    private static final ThreadLocal<String> rateLimitPrefix =
            ThreadLocal.withInitial(() -> "owner-controls-test:" + UUID.randomUUID() + ":");

    @AfterEach void releaseRateLimitPrefix() { rateLimitPrefix.remove(); }

    @TestConfiguration(proxyBeanMethods = false)
    static class RateLimitFixture {
        @Bean @Primary
        com.nirvana.application.security.RateLimitService ownerControlsTestRateLimits(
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
    @Autowired RazorpayProperties razorpay;

    long slotA, slotB;
    final String tag = UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase();

    static Authentication as(long id, String role) {
        var p = new UserPrincipal(id, "u" + id, "u" + id + "@example.test", "", true, List.of(new SimpleGrantedAuthority(role)));
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    static Authentication owner() { return as(OWNER, "ROLE_SPA_OWNER"); }
    static Authentication guest() { return as(GUEST, "ROLE_USER"); }
    static Authentication desk() { return as(GUEST, "ROLE_SPA_STAFF"); }
    static Authentication admin() { return as(ADMIN, "ROLE_PLATFORM_ADMIN"); }

    record Res(int status, JsonNode body) {}

    Res call(MockHttpServletRequestBuilder req, Authentication who, Object body) throws Exception {
        if (who != null) req = req.with(authentication(who));
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsBytes(body));
        var r = mvc.perform(req).andReturn().getResponse();
        String text = r.getContentAsString();
        return new Res(r.getStatus(), text.isBlank() ? null : json.readTree(text));
    }

    @BeforeEach void twoOpenSlots() throws Exception {
        LocalDate day = BookingTestDates.nextOpenDay(ZONE);
        assertEquals(200, call(put(SCHEDULE + "/therapists/1/days/" + day), owner(), Map.of("intervals", List.of(Map.of("kind", "WORK",
                "start", day.atTime(9, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(18, 0).atZone(ZONE).toOffsetDateTime().toString())))).status());
        var room = call(post(SCHEDULE + "/rooms"), owner(), Map.of("name", "Controls room " + tag, "active", true));
        slotA = slot(room.body().get("id").asLong(), day, 11);
        slotB = slot(room.body().get("id").asLong(), day, 15);
    }

    long slot(long room, LocalDate day, int hour) throws Exception {
        var slot = call(post(SCHEDULE + "/slots"), owner(), Map.of("roomId", room, "serviceId", 1,
                "start", day.atTime(hour, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(hour + 1, 0).atZone(ZONE).toOffsetDateTime().toString(), "capacity", 1));
        assertEquals(200, slot.status(), () -> String.valueOf(slot.body()));
        return slot.body().get("id").asLong();
    }

    Res book(long slot, String mode) throws Exception {
        return call(post("/api/bookings"), guest(),
                Map.of("slotId", slot, "spaId", SPA, "serviceId", 1, "guests", 1, "paymentMode", mode));
    }

    // ---------------------------------------------------------------- payment modes

    @Test void theOwnerChoosesHowCustomersPayAndCheckoutFollowsIt() throws Exception {
        var initial = call(get("/api/bookings/payment-options").param("spaId", "1"), guest(), null);
        assertEquals(200, initial.status());
        assertEquals("BOTH", initial.body().get("mode").asText());
        assertTrue(initial.body().get("offline").asBoolean());

        var atSpa = call(put("/api/owner/spas/1/payment-modes"), owner(), Map.of("mode", "AT_SPA"));
        assertEquals(200, atSpa.status(), () -> String.valueOf(atSpa.body()));
        assertFalse(atSpa.body().get("online").asBoolean());
        var options = call(get("/api/bookings/payment-options").param("spaId", "1"), guest(), null).body();
        assertFalse(options.get("online").asBoolean());
        assertTrue(options.get("offline").asBoolean());

        var online = book(slotA, "ONLINE");
        assertEquals(409, online.status(), () -> String.valueOf(online.body()));
        assertTrue(online.body().get("message").asText().contains("at the spa only"));
        assertEquals(2, book(slotA, "OFFLINE").status() / 100, "paying at the spa still books");

        Integer logged = jdbc.queryForObject("""
                SELECT COUNT(*) FROM admin_action_log WHERE entity_type='SPA' AND entity_id=1
                   AND JSON_UNQUOTE(JSON_EXTRACT(after_state,'$.paymentModes'))='AT_SPA'""", Integer.class);
        assertEquals(1, logged);
    }

    @Test void onlineOnlyNeedsTheGatewayAndRefusesPayAtSpaButNotTheDesk() throws Exception {
        var set = call(put("/api/owner/spas/1/payment-modes"), owner(), Map.of("mode", "ONLINE"));
        assertEquals(razorpay.readyForCheckout() ? 200 : 409, set.status(), () -> String.valueOf(set.body()));

        jdbc.update("UPDATE spa SET payment_modes='ONLINE' WHERE id=1");
        var offline = book(slotA, "OFFLINE");
        assertEquals(409, offline.status(), () -> String.valueOf(offline.body()));
        assertTrue(offline.body().get("message").asText().contains("online payment only"));

        var walkIn = call(post("/api/owner/spas/1/desk-appointments"), owner(), Map.of("slotId", slotB, "name", "Walk-in " + tag,
                "channel", "WALK_IN", "requestKey", "walkin-" + tag));
        assertEquals(200, walkIn.status(), () -> "the spa's own bookings are exempt: " + walkIn.body());
    }

    @Test void onlyTheOwnerChangesThePaymentMode() throws Exception {
        assertEquals(403, call(put("/api/owner/spas/1/payment-modes"), desk(), Map.of("mode", "AT_SPA")).status());
        assertEquals(403, call(put("/api/owner/spas/1/payment-modes"), guest(), Map.of("mode", "AT_SPA")).status());
        assertEquals(400, call(put("/api/owner/spas/1/payment-modes"), owner(), Map.of("mode", "CRYPTO")).status());
        assertEquals(400, call(put("/api/owner/spas/1/payment-modes"), owner(), Map.of()).status());
        assertEquals("BOTH", jdbc.queryForObject("SELECT payment_modes FROM spa WHERE id=1", String.class));
    }

    // ---------------------------------------------------------------- coupons

    Map<String, Object> coupon(String code) {
        Map<String, Object> c = new HashMap<>();
        c.put("code", code);
        c.put("discountType", "PERCENTAGE");
        c.put("percentOff", 20);
        c.put("validFrom", OffsetDateTime.now().minusDays(1).toString());
        c.put("validTo", OffsetDateTime.now().plusDays(30).toString());
        c.put("maxUsesPerUser", 1);
        return c;
    }

    JsonNode preview(long spa, long service, String code) throws Exception {
        var res = call(post("/api/v1/checkout/preview"), guest(),
                Map.of("spaId", spa, "serviceId", service, "guests", 1, "couponCode", code));
        assertEquals(200, res.status(), () -> String.valueOf(res.body()));
        return res.body();
    }

    @Test void anOwnersCouponWorksAtTheirSpaOnly() throws Exception {
        String code = "SPA1-" + tag;
        var created = call(post("/api/owner/spas/1/coupons"), owner(), coupon(code.toLowerCase()));
        assertEquals(200, created.status(), () -> String.valueOf(created.body()));
        assertEquals(code, created.body().get("code").asText(), "codes are stored in capitals");
        assertEquals("LIVE", created.body().get("state").asText());
        assertEquals(1L, jdbc.queryForObject("SELECT spa_id FROM coupon WHERE code=?", Long.class, code));

        var list = call(get("/api/owner/spas/1/coupons"), owner(), null);
        assertTrue(list.body().findValuesAsText("code").contains(code));

        JsonNode here = preview(SPA, 1, code);
        assertTrue(here.get("discountCents").asInt() > 0, here.toString());
        assertTrue(here.path("couponError").isMissingNode() || here.get("couponError").isNull(), here.toString());

        List<Map<String, Object>> elsewhere = jdbc.queryForList("""
                SELECT s.spa_id AS spa, s.id AS service FROM service s JOIN spa p ON p.id=s.spa_id
                 WHERE s.spa_id<>1 AND s.is_active=1 AND p.is_active=1 ORDER BY s.id LIMIT 1""");
        if (!elsewhere.isEmpty()) {
            JsonNode other = preview(((Number) elsewhere.get(0).get("spa")).longValue(),
                    ((Number) elsewhere.get(0).get("service")).longValue(), code);
            assertEquals(0, other.get("discountCents").asInt(), other.toString());
            assertTrue(other.get("couponError").asText().contains("cannot be used at this spa"), other.toString());
        }

        var off = coupon(code);
        off.put("active", false);
        var turnedOff = call(put("/api/owner/spas/1/coupons/" + created.body().get("id").asLong()), owner(), off);
        assertEquals(200, turnedOff.status(), () -> String.valueOf(turnedOff.body()));
        assertEquals("OFF", turnedOff.body().get("state").asText());
        assertEquals(0, preview(SPA, 1, code).get("discountCents").asInt());

        Integer logged = jdbc.queryForObject("SELECT COUNT(*) FROM admin_action_log WHERE entity_type='COUPON' AND entity_id=?",
                Integer.class, created.body().get("id").asLong());
        assertEquals(2, logged);
    }

    @Test void onlyCodesTheOwnerPublishesAppearOnTheOffersPage() throws Exception {
        String shown = "SHOWN-" + tag, hidden = "HIDDEN-" + tag;
        var publish = coupon(shown);
        publish.put("showOnOffers", true);
        var created = call(post("/api/owner/spas/1/coupons"), owner(), publish);
        assertEquals(200, created.status(), () -> String.valueOf(created.body()));
        assertTrue(created.body().get("showOnOffers").asBoolean());
        assertFalse(call(post("/api/owner/spas/1/coupons"), owner(), coupon(hidden)).body().get("showOnOffers").asBoolean(),
                "codes stay private unless the owner opts in");

        boolean bookable = Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT is_active=1 AND is_verified=1 AND kyc_status='APPROVED' FROM spa WHERE id=1", Boolean.class));
        var offers = call(get("/api/offers"), null, null);
        assertEquals(200, offers.status(), "anyone can read the offers page");
        List<String> codes = offers.body().findValuesAsText("code");
        assertEquals(bookable, codes.contains(shown), codes::toString);
        assertFalse(codes.contains(hidden), codes::toString);

        var withdraw = coupon(shown);
        withdraw.put("showOnOffers", false);
        call(put("/api/owner/spas/1/coupons/" + created.body().get("id").asLong()), owner(), withdraw);
        assertFalse(call(get("/api/offers"), null, null).body().findValuesAsText("code").contains(shown));
    }

    @Test void couponRulesAndBoundaries() throws Exception {
        String code = "RULES-" + tag;
        assertEquals(200, call(post("/api/owner/spas/1/coupons"), owner(), coupon(code)).status());
        assertEquals(409, call(post("/api/owner/spas/1/coupons"), owner(), coupon(code)).status(), "codes are unique on Nirvana");

        var tooMuch = coupon("BIG-" + tag);
        tooMuch.put("percentOff", 95);
        assertEquals(400, call(post("/api/owner/spas/1/coupons"), owner(), tooMuch).status());

        var flatCapped = coupon("FLAT-" + tag);
        flatCapped.put("discountType", "FLAT");
        flatCapped.put("amountOffCents", 20000);
        flatCapped.put("maxDiscountCents", 10000);
        assertEquals(400, call(post("/api/owner/spas/1/coupons"), owner(), flatCapped).status());

        var backwards = coupon("BACK-" + tag);
        backwards.put("validTo", OffsetDateTime.now().minusDays(2).toString());
        assertEquals(400, call(post("/api/owner/spas/1/coupons"), owner(), backwards).status());

        Long foreignService = jdbc.queryForList("SELECT id FROM service WHERE spa_id<>1 ORDER BY id LIMIT 1", Long.class)
                .stream().findFirst().orElse(null);
        if (foreignService != null) {
            var foreign = coupon("SVC-" + tag);
            foreign.put("serviceIds", List.of(foreignService));
            assertEquals(400, call(post("/api/owner/spas/1/coupons"), owner(), foreign).status());
        }
        var mine = coupon("SVC1-" + tag);
        mine.put("serviceIds", List.of(1));
        var scoped = call(post("/api/owner/spas/1/coupons"), owner(), mine);
        assertEquals(200, scoped.status(), () -> String.valueOf(scoped.body()));
        assertEquals(List.of(1), json.convertValue(scoped.body().get("serviceIds"), List.class));
    }

    @Test void couponsBelongToOneSpaAndOnlyItsOwner() throws Exception {
        var created = call(post("/api/owner/spas/1/coupons"), owner(), coupon("MINE-" + tag));
        long id = created.body().get("id").asLong();
        assertEquals(403, call(get("/api/owner/spas/1/coupons"), desk(), null).status());
        assertEquals(403, call(get("/api/owner/spas/1/coupons"), guest(), null).status());
        assertEquals(403, call(post("/api/owner/spas/1/coupons"), guest(), coupon("NOPE-" + tag)).status());
        // Through another spa's address the coupon doesn't exist, even for someone allowed there.
        assertEquals(404, call(put("/api/owner/spas/2/coupons/" + id), admin(), coupon("MINE-" + tag)).status());
        assertFalse(call(get("/api/owner/spas/2/coupons"), admin(), null).body().findValuesAsText("code").contains("MINE-" + tag));
        var renamed = call(put("/api/owner/spas/1/coupons/" + id), owner(), coupon("OTHER-" + tag));
        assertEquals(400, renamed.status(), "a code can't be changed");
    }

    // ---------------------------------------------------------------- refunds

    long paidBooking(int cents) throws Exception {
        var booked = book(slotA, "OFFLINE");
        assertEquals(2, booked.status() / 100, () -> String.valueOf(booked.body()));
        long booking = booked.body().get("bookingId").asLong();
        em.flush();
        jdbc.update("""
                INSERT INTO payment (created_at, updated_at, amount_cents, currency, fee_cents, gateway, payment_status,
                                     refunded_cents, total_price, transaction_id, booking_id, version, captured_at)
                VALUES (UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), ?, 'INR', 0, 'RAZORPAY', 'CAPTURED', 0, ?, ?, ?, 0, UTC_TIMESTAMP(6))""",
                cents, cents / 100.0, "pay_test" + UUID.randomUUID().toString().replace("-", "").substring(0, 14), booking);
        em.clear();
        return booking;
    }

    @Test void theOwnerRefundsPartOfAnOnlinePaymentWithinWhatWasPaid() throws Exception {
        long booking = paidBooking(50000);
        String path = "/api/owner/spas/1/bookings/" + booking + "/refund";

        var quote = call(get(path), owner(), null);
        assertEquals(200, quote.status(), () -> String.valueOf(quote.body()));
        assertTrue(quote.body().get("paidOnline").asBoolean());
        assertEquals(50000, quote.body().get("availableCents").asInt());
        assertFalse(quote.body().get("inProgress").asBoolean());

        assertEquals(400, call(post(path), owner(), Map.of("amountCents", 10000)).status(), "a reason is required");
        assertEquals(400, call(post(path), owner(), Map.of("amountCents", 60000, "reason", "Too much")).status());
        assertEquals(400, call(post(path), owner(), Map.of("amountCents", -5, "reason", "Negative")).status());

        var refunded = call(post(path), owner(), Map.of("amountCents", 15000, "reason", "Therapist ran late " + tag));
        assertEquals(200, refunded.status(), () -> String.valueOf(refunded.body()));
        assertEquals(15000, refunded.body().get("amountCents").asInt());
        assertFalse(refunded.body().get("preferVoucher").asBoolean(), "owners return money, not vouchers");
        assertEquals("PROCESSING", refunded.body().get("status").asText(), "the refund worker sends it to Razorpay");

        var after = call(get(path), owner(), null).body();
        assertTrue(after.get("inProgress").asBoolean());
        assertEquals(409, call(post(path), owner(), Map.of("amountCents", 1000, "reason", "Again")).status(),
                "one refund at a time per booking");

        Integer logged = jdbc.queryForObject("SELECT COUNT(*) FROM admin_action_log WHERE entity_type='REFUND' AND actor_user_id=? AND reason=?",
                Integer.class, OWNER, "Therapist ran late " + tag);
        assertTrue(logged >= 1, "the refund is in the audit log under the owner");
    }

    @Test void refundsAreOwnerOnlyAndForThisSpasOnlinePayments() throws Exception {
        var unpaid = book(slotB, "OFFLINE");
        long unpaidId = unpaid.body().get("bookingId").asLong();
        em.flush();
        var quote = call(get("/api/owner/spas/1/bookings/" + unpaidId + "/refund"), owner(), null);
        assertEquals(200, quote.status());
        assertFalse(quote.body().get("paidOnline").asBoolean());
        assertEquals(409, call(post("/api/owner/spas/1/bookings/" + unpaidId + "/refund"), owner(),
                Map.of("reason", "Nothing was paid")).status());

        long booking = paidBooking(30000);
        String path = "/api/owner/spas/1/bookings/" + booking + "/refund";
        assertEquals(403, call(post(path), desk(), Map.of("reason", "Desk can't")).status());
        assertEquals(403, call(post(path), guest(), Map.of("reason", "Guest can't")).status());
        assertEquals(403, call(get(path), desk(), null).status());
        // The booking isn't at spa 2, so it can't be refunded through spa 2's address.
        assertEquals(404, call(post("/api/owner/spas/2/bookings/" + booking + "/refund"), admin(),
                Map.of("reason", "Wrong spa")).status());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM payment_refund WHERE booking_id=?", Integer.class, booking));
    }
}
