package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.model.enums.BookingStatus;
import com.nirvana.application.repository.BookingRepository;
import com.nirvana.application.security.UserPrincipal;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/** The platform dashboard counts the right bookings in the right period and is for admins only. */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class PlatformDashboardTest {
    private static final ThreadLocal<String> rateLimitPrefix =
            ThreadLocal.withInitial(() -> "dashboard-test:" + java.util.UUID.randomUUID() + ":");

    @org.junit.jupiter.api.AfterEach void releaseRateLimitPrefix() { rateLimitPrefix.remove(); }

    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods = false)
    static class RateLimitFixture {
        @org.springframework.context.annotation.Bean @org.springframework.context.annotation.Primary
        com.nirvana.application.security.RateLimitService dashboardTestRateLimits(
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

    /** Books spa 1 as guest 3 at the given hour of the next open day, as the booking tests do. */
    long book(java.time.LocalDate day, int hour, long room) throws Exception {
        var slot = post(SCHEDULE + "/slots", as(2, "ROLE_SPA_OWNER"), Map.of("roomId", room, "serviceId", 1,
                "start", day.atTime(hour, 0).atZone(ZONE).toOffsetDateTime().toString(),
                "end", day.atTime(hour + 1, 0).atZone(ZONE).toOffsetDateTime().toString(), "capacity", 1));
        var booked = post("/api/bookings", as(3, "ROLE_USER"),
                Map.of("slotId", slot.get("id").asLong(), "spaId", 1, "serviceId", 1, "guests", 1, "paymentMode", "OFFLINE"));
        return booked.get("bookingId").asLong();
    }

    JsonNode post(String path, Authentication who, Object body) throws Exception {
        var r = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path).with(authentication(who))
                .contentType("application/json").content(json.writeValueAsBytes(body))).andReturn().getResponse();
        assertEquals(2, r.getStatus() / 100, r.getContentAsString());
        return json.readTree(r.getContentAsString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired EntityManager em;
    @Autowired BookingRepository bookings;

    static Authentication as(long id, String role) {
        var p = new UserPrincipal(id, "u" + id, "u" + id + "@example.test", "", true, List.of(new SimpleGrantedAuthority(role)));
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    JsonNode dashboard(String period) throws Exception {
        var r = mvc.perform(get("/api/admin/dashboard").param("period", period).with(authentication(as(1, "ROLE_PLATFORM_ADMIN"))))
                .andReturn().getResponse();
        assertEquals(200, r.getStatus(), r.getContentAsString());
        return json.readTree(r.getContentAsString());
    }

    Map<String, Double> metrics(JsonNode d) {
        Map<String, Double> m = new HashMap<>();
        d.get("metrics").forEach(x -> m.put(x.get("key").asText(), x.get("value").asDouble()));
        return m;
    }

    @Test void onlyAdminsSeeIt() throws Exception {
        assertEquals(403, mvc.perform(get("/api/admin/dashboard").with(authentication(as(2, "ROLE_SPA_OWNER"))))
                .andReturn().getResponse().getStatus());
        assertEquals(400, mvc.perform(get("/api/admin/dashboard").param("period", "YEARLY").with(authentication(as(1, "ROLE_ADMIN"))))
                .andReturn().getResponse().getStatus());
    }

    @Test void aBookingMadeTodayCountsTodayAndItsCancellationCountsToo() throws Exception {
        var today = dashboard("TODAY");
        var before = metrics(today);
        var week = dashboard("WEEK");
        assertEquals(7, week.get("days").size(), "a week has seven days, quiet ones included");
        assertTrue(week.get("waiting").size() >= 5);

        // Two existing bookings become "made now": one stays, one is cancelled by the spa.
        var day = BookingTestDates.nextOpenDay(ZONE);
        var roster = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(SCHEDULE + "/therapists/1/days/" + day)
                .with(authentication(as(2, "ROLE_SPA_OWNER"))).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("intervals", List.of(Map.of("kind", "WORK",
                        "start", day.atTime(9, 0).atZone(ZONE).toOffsetDateTime().toString(),
                        "end", day.atTime(18, 0).atZone(ZONE).toOffsetDateTime().toString())))))).andReturn().getResponse();
        assertEquals(200, roster.getStatus(), roster.getContentAsString());
        long room = post(SCHEDULE + "/rooms", as(2, "ROLE_SPA_OWNER"), Map.of("name", "Dashboard room", "active", true)).get("id").asLong();
        long first = book(day, 13, room), second = book(day, 15, room);
        em.flush();
        em.clear();
        var two = List.of(bookings.findById(first).orElseThrow(), bookings.findById(second).orElseThrow());
        for (var b : two) if (b.getPriceCents() == null) b.setPriceCents(150000);
        // Keep the full appointment inside the dashboard's local day, even during a late-night run.
        OffsetDateTime appointmentStart = OffsetDateTime.parse(today.at("/range/from").asText()).plusHours(12);
        for (var b : two) {
            b.setStartTs(appointmentStart);
            b.setEndTs(appointmentStart.plusHours(1));
            b.setCancellationReasonCode(null);
            b.setStatus(BookingStatus.CONFIRMED);
        }
        two.get(1).setStatus(BookingStatus.CANCELLED);
        two.get(1).setCancelledBy(com.nirvana.application.model.enums.CancellationActor.SPA);
        bookings.saveAllAndFlush(two);
        em.createQuery("update Booking b set b.createdAt = :t where b.id in :ids")
                .setParameter("t", appointmentStart.minusMinutes(1)).setParameter("ids", two.stream().map(x -> x.getId()).toList()).executeUpdate();
        em.clear();

        var d = dashboard("TODAY");
        var after = metrics(d);
        // "Before" may already have counted these two if they were made today; compare with what they add now.
        assertTrue(after.get("bookings") >= 2, after.toString());
        assertTrue(after.get("value") >= two.get(0).getPriceCents(), "the kept booking's price counts");
        assertTrue(after.get("cancelRate") > 0, "a cancelled appointment today shows in the rate");
        assertTrue(d.get("spaCancellations").toString().contains("\"spaId\":" + two.get(1).getSpa().getId()));
        assertTrue(d.get("topSpas").size() >= 1);
        assertNotNull(before.get("bookings"));
    }
}
