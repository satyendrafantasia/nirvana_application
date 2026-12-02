package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * The desk gives an appointment to another therapist at the same time: only someone working then, free for the
 * whole appointment and offering the treatment; never against a type the guest asked for unless they agreed.
 */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class TherapistSwapTest {
    private static final ThreadLocal<String> rateLimitPrefix =
            ThreadLocal.withInitial(() -> "therapist-swap-test:" + UUID.randomUUID() + ":");

    @AfterEach void releaseRateLimitPrefix() { rateLimitPrefix.remove(); }

    @TestConfiguration(proxyBeanMethods = false)
    static class RateLimitFixture {
        @Bean @Primary
        com.nirvana.application.security.RateLimitService therapistSwapTestRateLimits(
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
    static final String SPA = "/api/owner/spas/1";
    static final String SCHEDULE = SPA + "/schedule";
    static final long OWNER = 2, GUEST = 3, ADMIN = 1;

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;

    // Starts with a letter: six digits in a row would be scrubbed from the audit trail as a one-time code.
    final String tag = "t" + UUID.randomUUID().toString().substring(0, 5);
    LocalDate day;
    long roomA, roomB, slotA, slotB, booking, original, cover, offDuty, otherTreatment;

    static Authentication as(long id, String role) {
        var p = new UserPrincipal(id, "u" + id, "u" + id + "@example.test", "", true, List.of(new SimpleGrantedAuthority(role)));
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    static Authentication owner() { return as(OWNER, "ROLE_SPA_OWNER"); }
    static Authentication guest() { return as(GUEST, "ROLE_USER"); }

    record Res(int status, JsonNode body) {}

    Res call(MockHttpServletRequestBuilder req, Authentication who, Object body) throws Exception {
        if (who != null) req = req.with(authentication(who));
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsBytes(body));
        var r = mvc.perform(req).andReturn().getResponse();
        String text = r.getContentAsString();
        return new Res(r.getStatus(), text.isBlank() ? null : json.readTree(text));
    }

    void works(long therapist) throws Exception {
        var res = call(put(SCHEDULE + "/therapists/" + therapist + "/days/" + day), owner(), Map.of("intervals", List.of(Map.of("kind", "WORK",
                "start", day.atTime(9, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(18, 0).atZone(ZONE).toOffsetDateTime().toString()))));
        assertEquals(200, res.status(), () -> String.valueOf(res.body()));
    }

    void away(long therapist) throws Exception {
        var res = call(put(SCHEDULE + "/therapists/" + therapist + "/days/" + day), owner(), Map.of("intervals", List.of(Map.of("kind", "TIME_OFF",
                "start", day.atTime(9, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(18, 0).atZone(ZONE).toOffsetDateTime().toString()))));
        assertEquals(200, res.status(), () -> String.valueOf(res.body()));
    }

    long therapist(String name, String type, long service) throws Exception {
        var res = call(post(SPA + "/therapists"), owner(), Map.of("name", name + " " + tag, "type", type, "active", true,
                "available", true, "serviceIds", List.of(service), "publicName", name));
        assertEquals(200, res.status(), () -> String.valueOf(res.body()));
        return res.body().get("id").asLong();
    }

    long slot(long room) throws Exception {
        var res = call(post(SCHEDULE + "/slots"), owner(), Map.of("roomId", room, "serviceId", 1,
                "start", day.atTime(14, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(15, 0).atZone(ZONE).toOffsetDateTime().toString(), "capacity", 1));
        assertEquals(200, res.status(), () -> String.valueOf(res.body()));
        return res.body().get("id").asLong();
    }

    long book(long slot) throws Exception {
        var res = call(post("/api/bookings"), guest(), Map.of("slotId", slot, "spaId", 1, "serviceId", 1, "guests", 1, "paymentMode", "OFFLINE"));
        assertEquals(2, res.status() / 100, () -> String.valueOf(res.body()));
        em.flush();
        return res.body().get("bookingId").asLong();
    }

    long therapistOf(long booking) {
        em.flush();
        return jdbc.queryForObject("SELECT therapist_id FROM booking WHERE id=?", Long.class, booking);
    }

    String path(long booking) { return SPA + "/desk/bookings/" + booking + "/therapist"; }

    @BeforeEach void aBookedAppointmentAndATeam() throws Exception {
        day = BookingTestDates.nextOpenDay(ZONE);
        works(1);
        cover = therapist("Cover", "Massage", 1);
        works(cover);
        offDuty = therapist("Away", "Massage", 1);
        away(offDuty);
        long otherService = jdbc.queryForList("SELECT id FROM service WHERE spa_id=1 AND id<>1 ORDER BY id LIMIT 1", Long.class)
                .stream().findFirst().orElse(1L);
        otherTreatment = otherService == 1L ? -1 : therapist("Facialist", "Facial", otherService);
        if (otherTreatment > 0) works(otherTreatment);
        roomA = call(post(SCHEDULE + "/rooms"), owner(), Map.of("name", "Swap A " + tag, "active", true)).body().get("id").asLong();
        roomB = call(post(SCHEDULE + "/rooms"), owner(), Map.of("name", "Swap B " + tag, "active", true)).body().get("id").asLong();
        slotA = slot(roomA);
        slotB = slot(roomB);
        booking = book(slotA);
        original = therapistOf(booking);
    }

    @Test void theDeskSeesWhoCanTakeOverAndSwapsToThem() throws Exception {
        var candidates = call(get(path(booking) + "/candidates"), owner(), null);
        assertEquals(200, candidates.status(), () -> String.valueOf(candidates.body()));
        List<Long> ids = candidates.body().findValues("id").stream().map(JsonNode::asLong).toList();
        long replacement = original == cover ? 1 : cover;
        assertTrue(ids.contains(replacement), ids.toString());
        assertFalse(ids.contains(original), "the current therapist isn't offered");
        assertFalse(ids.contains(offDuty), "someone not working then isn't offered");
        if (otherTreatment > 0) assertFalse(ids.contains(otherTreatment), "someone who doesn't offer the treatment isn't offered");

        var swapped = call(post(path(booking)), owner(), Map.of("therapistId", replacement, "reason", "Unwell today " + tag));
        assertEquals(200, swapped.status(), () -> String.valueOf(swapped.body()));
        assertEquals(replacement, therapistOf(booking));
        assertEquals(slotA, jdbc.queryForObject("SELECT slot_id FROM booking WHERE id=?", Long.class, booking), "same time");
        assertEquals(roomA, jdbc.queryForObject("SELECT room_id FROM booking WHERE id=?", Long.class, booking), "same room");

        var history = call(get(SPA + "/desk/bookings/" + booking + "/history"), owner(), null);
        assertTrue(history.body().findValuesAsText("reason").stream().anyMatch(r -> r.startsWith("Therapist changed from") && r.endsWith("Unwell today " + tag)),
                String.valueOf(history.body()));
        String after = jdbc.queryForObject("""
                SELECT after_state FROM admin_action_log WHERE entity_type='BOOKING' AND entity_id=? ORDER BY id DESC LIMIT 1""", String.class, booking);
        assertTrue(after.contains("THERAPIST_CHANGED"), after);
    }

    @Test void refusesSomeoneOffDutyBusyOrAlreadyOnIt() throws Exception {
        assertEquals(409, call(post(path(booking)), owner(), Map.of("therapistId", offDuty)).status());
        if (otherTreatment > 0) assertEquals(409, call(post(path(booking)), owner(), Map.of("therapistId", otherTreatment)).status());
        assertEquals(409, call(post(path(booking)), owner(), Map.of("therapistId", original)).status(), "already theirs");

        long second = book(slotB); // the other therapist takes the parallel appointment
        long busy = therapistOf(second);
        assertNotEquals(original, busy);
        var offered = call(get(path(booking) + "/candidates"), owner(), null).body();
        assertFalse(offered.findValues("id").stream().map(JsonNode::asLong).toList().contains(busy),
                () -> "busy=" + busy + " original=" + original + " cover=" + cover + " offered=" + offered + " bookings="
                        + jdbc.queryForList("SELECT id,therapist_id,room_id,status,start_ts,end_ts FROM booking WHERE slot_id IN (?,?)", slotA, slotB));
        var clash = call(post(path(booking)), owner(), Map.of("therapistId", busy));
        assertEquals(409, clash.status(), () -> String.valueOf(clash.body()));
        assertTrue(clash.body().get("message").asText().contains("isn't free"));
        assertEquals(original, therapistOf(booking), "nothing changed");
    }

    @Test void keepsAPromiseAboutTherapistTypeUnlessTheGuestAgreed() throws Exception {
        jdbc.update("UPDATE booking SET therapist_preference='LABEL', therapist_type='Thai specialist' WHERE id=?", booking);
        em.clear();
        long replacement = original == cover ? 1 : cover;
        var refused = call(post(path(booking)), owner(), Map.of("therapistId", replacement));
        assertEquals(409, refused.status(), () -> String.valueOf(refused.body()));
        assertTrue(refused.body().get("message").asText().contains("Thai specialist"));
        var candidates = call(get(path(booking) + "/candidates"), owner(), null).body();
        assertFalse(candidates.get(0).get("sameType").asBoolean());

        var agreed = call(post(path(booking)), owner(), Map.of("therapistId", replacement, "differentTypeAgreed", true,
                "reason", "Guest agreed on the phone"));
        assertEquals(200, agreed.status(), () -> String.valueOf(agreed.body()));
        assertEquals(replacement, therapistOf(booking));
    }

    @Test void aGuestWhoChoseTheirTherapistIsTold() throws Exception {
        jdbc.update("UPDATE booking SET therapist_preference='NAMED' WHERE id=?", booking);
        em.clear();
        long replacement = original == cover ? 1 : cover;
        var swapped = call(post(path(booking)), owner(), Map.of("therapistId", replacement));
        assertEquals(200, swapped.status(), () -> String.valueOf(swapped.body()));
        assertTrue(swapped.body().get("guestNotified").asBoolean());
    }

    @Test void onlyThisSpasDeskAndOnlyLiveAppointments() throws Exception {
        long replacement = original == cover ? 1 : cover;
        assertEquals(403, call(post(path(booking)), guest(), Map.of("therapistId", replacement)).status());
        assertEquals(403, call(get(path(booking) + "/candidates"), as(GUEST, "ROLE_SPA_STAFF"), null).status(),
                "front-desk staff of another spa");
        assertEquals(404, call(post("/api/owner/spas/2/desk/bookings/" + booking + "/therapist"), as(ADMIN, "ROLE_PLATFORM_ADMIN"),
                Map.of("therapistId", replacement)).status());
        assertEquals(400, call(post(path(booking)), owner(), Map.of("reason", "no therapist")).status());

        jdbc.update("UPDATE booking SET status='CANCELLED' WHERE id=?", booking);
        em.clear();
        assertEquals(409, call(post(path(booking)), owner(), Map.of("therapistId", replacement)).status());
        assertEquals(original, therapistOf(booking));
    }
}
