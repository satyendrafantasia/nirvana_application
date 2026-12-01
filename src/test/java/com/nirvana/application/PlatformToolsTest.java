package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.security.UserPrincipal;
import com.nirvana.application.service.impl.SpaSearchService;
import jakarta.persistence.EntityManager;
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

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** The platform team's tools: limited roles, moderation, suspension, exports, status, broadcasts, audit. */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class PlatformToolsTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;
    @Autowired SpaSearchService search;

    static Authentication as(long id, String role) {
        var p = new UserPrincipal(id, "u" + id, "u" + id + "@example.test", "", true, List.of(new SimpleGrantedAuthority(role)));
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    static final Authentication ADMIN = as(1, "ROLE_PLATFORM_ADMIN"), SUPPORT = as(1, "ROLE_SUPPORT"),
            FINANCE = as(1, "ROLE_FINANCE"), OWNER = as(2, "ROLE_SPA_OWNER"), GUEST = as(3, "ROLE_USER");

    record Res(int status, JsonNode body, String text) {}

    Res call(MockHttpServletRequestBuilder req, Authentication who, Object body) throws Exception {
        if (who != null) req = req.with(authentication(who));
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsBytes(body));
        var r = mvc.perform(req).andReturn().getResponse();
        String text = r.getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        JsonNode node = null;
        if (!text.isBlank() && (text.startsWith("{") || text.startsWith("["))) node = json.readTree(text);
        return new Res(r.getStatus(), node, text);
    }

    int status(MockHttpServletRequestBuilder req, Authentication who, Object body) throws Exception {
        return call(req, who, body).status();
    }

    @Test void deploymentEndpointIsRestrictedToPlatformAdmins() throws Exception {
        String endpoint = "/api/admin/deployment-status";
        for (var user : List.of(SUPPORT, FINANCE, OWNER, GUEST)) {
            assertEquals(403, status(get(endpoint), user, null));
        }
        assertTrue(List.of(401, 403).contains(status(get(endpoint), null, null)));
        // The test application has no EC2 snapshot mounted. Both admin roles reach the handler.
        for (var user : List.of(ADMIN, as(1, "ROLE_ADMIN"))) {
            assertEquals(503, status(get(endpoint), user, null));
        }
    }

    @Test void readsOnlyTypedDeploymentMetadata(@org.junit.jupiter.api.io.TempDir java.nio.file.Path dir) throws Exception {
        var file = dir.resolve("status.json");
        String sha = "a".repeat(40);
        String time = "2026-12-01T18:21:21.123456+00:00";
        java.nio.file.Files.writeString(file, json.writeValueAsString(Map.of("liveCommit", sha, "deployedAt", time,
                "observedAt", time, "lastDeployment", Map.of("outcome", "ROLLED_BACK", "commit", sha, "at", time))));
        var controller = new com.nirvana.application.controller.AdminDeploymentController(json, file.toString());
        var response = controller.status();
        assertEquals("no-store", response.getHeaders().getCacheControl());
        assertEquals(sha, response.getBody().liveCommit());
        assertEquals("ROLLED_BACK", response.getBody().lastDeployment().outcome().name());
    }

    private long insertFeaturedFixture(String city, boolean featured) {
        jdbc.update("""
                INSERT INTO spa (created_at,updated_at,version,name,city,commission_pct,default_currency,
                                 is_active,is_featured,is_verified,kyc_status,tax_percent,timezone)
                VALUES (NOW(),NOW(),0,'Featured fixture',?,0,'INR',1,?,1,'APPROVED',0,'Asia/Kolkata')
                """, city, featured);
        return jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    }

    @Test void onlyAdminsFeaturePublicSpasInTheirOwnCity() throws Exception {
        var ids = List.of(insertFeaturedFixture("Fixture City", false), insertFeaturedFixture("Fixture City", false),
                insertFeaturedFixture("Other City", true));
        var endpoint = "/api/admin/featured-spas/" + ids.get(0);
        var featured = get("/api/spas/featured").param("city", " Fixture City ");
        var choice = Map.of("city", "Fixture City", "featured", true);
        assertEquals(400, status(get("/api/spas/featured"), null, null));
        assertEquals(0, call(featured, null, null).body().path("totalElements").asInt());
        assertEquals(403, status(put(endpoint), OWNER, choice));
        assertEquals(403, status(put(endpoint), SUPPORT, choice));
        assertEquals(409, status(put(endpoint), ADMIN, Map.of("city", "Other City", "featured", true)));
        assertEquals(204, status(put(endpoint), ADMIN, choice));
        em.flush();
        var cards = call(featured, null, null).body().get("content");
        assertEquals(1, cards.size());
        assertEquals(ids.get(0).longValue(), cards.get(0).get("id").asLong());
        assertTrue(cards.get(0).get("featured").asBoolean());
        assertEquals(204, status(put(endpoint), ADMIN, Map.of("city", "Fixture City", "featured", false)));
        em.flush();
        assertEquals(0, call(featured, null, null).body().get("content").size());
        jdbc.update("UPDATE spa SET is_active=0, is_featured=1 WHERE id=?", ids.get(0));
        em.clear();
        assertEquals(409, status(put(endpoint), ADMIN, choice));
        assertEquals(0, call(featured, null, null).body().get("content").size());
    }

    @Test void coordinatesOnlyResolveToAnUnambiguousNearbyCatalogueCity() throws Exception {
        var ids = List.of(insertFeaturedFixture("Gurugram", false), insertFeaturedFixture("Gurugram", false));
        var route = post("/api/public/discovery/catalogue-city");
        var point = Map.of("latitude", -25, "longitude", 130);
        for (long id : ids) jdbc.update("UPDATE spa SET latitude=-25, longitude=130, city='Gurugram', is_active=1, is_verified=1, kyc_status='APPROVED' WHERE id=?", id);
        assertEquals("Gurugram", call(route, null, point).body().get("city").asText());
        jdbc.update("UPDATE spa SET city='Gurgaon' WHERE id=?", ids.get(1));
        assertFalse(call(route, null, point).body().get("city").isNull());
        jdbc.update("UPDATE spa SET city='Delhi' WHERE id=?", ids.get(1));
        assertTrue(call(route, null, point).body().get("city").isNull());
        assertTrue(call(route, null, Map.of("latitude", -60, "longitude", 90)).body().get("city").isNull());
    }

    @Test void supportAndFinanceEachGetTheirOwnPart() throws Exception {
        // Support: bookings, guests, inbox, reviews; no roles, money or settings.
        assertEquals(200, status(get("/api/admin/bookings"), SUPPORT, null));
        assertEquals(200, status(get("/api/admin/dashboard"), SUPPORT, null));
        assertEquals(200, status(get("/api/admin/users"), SUPPORT, null));
        assertEquals(200, status(get("/api/admin/reviews"), SUPPORT, null));
        assertEquals(403, status(put("/api/admin/users/3/roles"), SUPPORT, Map.of("roles", List.of("ROLE_ADMIN"))));
        assertEquals(403, status(post("/api/admin/bookings/1/refund"), SUPPORT, Map.of("reason", "x")));
        assertEquals(403, status(get("/api/admin/exports/refunds.csv").param("from", "2026-01-01").param("to", "2026-01-31"), SUPPORT, null));
        assertEquals(403, status(get("/api/admin/integrations"), SUPPORT, null));
        assertEquals(403, status(put("/api/admin/spa-status/1"), SUPPORT, Map.of("suspended", true, "reason", "x")));
        // Finance: money and exports; no reviews or accounts.
        assertEquals(200, status(get("/api/admin/bookings"), FINANCE, null));
        assertEquals(200, status(get("/api/admin/exports/refunds.csv").param("from", "2026-01-01").param("to", "2026-01-31"), FINANCE, null));
        assertNotEquals(403, status(post("/api/admin/bookings/999999/refund"), FINANCE, Map.of("reason", "x")));
        assertEquals(403, status(get("/api/admin/reviews"), FINANCE, null));
        assertEquals(403, status(get("/api/admin/users"), FINANCE, null));
        // Spa owners see none of it.
        for (String path : List.of("/api/admin/bookings", "/api/admin/reviews", "/api/admin/audit-log", "/api/admin/integrations"))
            assertEquals(403, status(get(path), OWNER, null), path);
    }

    @Test void guestsReportAReviewAndSupportHidesAndRestoresIt() throws Exception {
        Map<String, Object> review = jdbc.queryForMap("SELECT id, user_id, spa_id FROM review WHERE is_visible = 1 ORDER BY id LIMIT 1");
        long id = ((Number) review.get("id")).longValue(), author = ((Number) review.get("user_id")).longValue(),
                spa = ((Number) review.get("spa_id")).longValue();
        long reporter = author == 3 ? 2 : 3;
        jdbc.update("UPDATE review SET reported_count = 0 WHERE id = ?", id);
        jdbc.update("DELETE FROM review_report WHERE review_id = ?", id);

        assertEquals(400, status(post("/api/reviews/" + id + "/report"), as(author, "ROLE_USER"), Map.of()), "not your own review");
        assertEquals(200, status(post("/api/reviews/" + id + "/report"), as(reporter, "ROLE_USER"), Map.of("reason", "Rude language")));
        assertEquals(200, status(post("/api/reviews/" + id + "/report"), as(reporter, "ROLE_USER"), Map.of()), "twice is fine");
        assertEquals(1, jdbc.queryForObject("SELECT reported_count FROM review WHERE id = ?", Integer.class, id), "counted once");

        var reported = call(get("/api/admin/reviews"), SUPPORT, null);
        assertTrue(reported.text().contains("Rude language"), reported.text());

        assertEquals(400, status(put("/api/admin/reviews/" + id + "/visibility"), SUPPORT, Map.of("visible", false)), "a reason is required");
        assertEquals(200, status(put("/api/admin/reviews/" + id + "/visibility"), SUPPORT, Map.of("visible", false, "reason", "Abusive")));
        em.flush();
        assertFalse(jdbc.queryForObject("SELECT is_visible FROM review WHERE id = ?", Boolean.class, id));
        var publicList = call(get("/api/spas/" + spa + "/reviews").param("size", "100"), null, null);
        assertFalse(publicList.text().contains("\"id\":" + id + ","), "hidden from the spa page");
        long visible = jdbc.queryForObject("SELECT COUNT(*) FROM review WHERE spa_id = ? AND is_visible = 1", Long.class, spa);
        assertEquals(visible, jdbc.queryForObject("SELECT rating_count FROM spa WHERE id = ?", Long.class, spa), "rating follows visible reviews");
        assertTrue(call(get("/api/admin/reviews").param("filter", "HIDDEN"), SUPPORT, null).text().contains("Abusive"));

        assertEquals(200, status(put("/api/admin/reviews/" + id + "/visibility"), SUPPORT, Map.of("visible", true, "reason", "Checked, fine")));
        em.flush();
        assertEquals(0, jdbc.queryForObject("SELECT reported_count FROM review WHERE id = ?", Integer.class, id));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM admin_action_log WHERE entity_type='REVIEW' AND entity_id=? AND reason='Abusive'", Integer.class, id));
    }

    @Test void anAdminSuspendsASpaAndPutsItBackAndTheAuditLogShowsBoth() throws Exception {
        jdbc.update("UPDATE spa SET is_active = 1, suspended_at = NULL WHERE id = 1");
        var off = call(put("/api/admin/spa-status/1"), ADMIN, Map.of("suspended", true, "reason", "Repeated guest complaints"));
        assertEquals(200, off.status(), off.text());
        assertFalse(off.body().get("active").asBoolean());
        assertEquals("Repeated guest complaints", off.body().get("suspensionReason").asText());
        assertEquals(409, status(put("/api/admin/spa-status/1"), ADMIN, Map.of("suspended", true, "reason", "again")));
        var back = call(put("/api/admin/spa-status/1"), ADMIN, Map.of("suspended", false, "reason", "Resolved with the owner"));
        assertTrue(back.body().get("active").asBoolean());
        assertTrue(back.body().get("suspendedAt").isNull());
        assertEquals(200, status(get("/api/admin/spa-status/1"), SUPPORT, null));

        var log = call(get("/api/admin/audit-log").param("entity", "spa").param("entityId", "1"), ADMIN, null);
        assertEquals(200, log.status(), log.text());
        assertTrue(log.text().contains("Repeated guest complaints") && log.text().contains("Resolved with the owner"));
        assertTrue(log.body().get("entities").toString().contains("SPA"));
    }

    @Test void exportsAreSpreadsheetSafeCsv() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Kolkata"));
        var bookings = call(get("/api/admin/exports/bookings.csv").param("from", today.minusYears(1).toString()).param("to", today.plusMonths(6).toString()), FINANCE, null);
        assertEquals(400, bookings.status(), "more than a year");
        bookings = call(get("/api/admin/exports/bookings.csv").param("from", today.minusMonths(6).toString()).param("to", today.plusMonths(6).toString()), SUPPORT, null);
        assertEquals(200, bookings.status(), bookings.text());
        assertTrue(bookings.text().startsWith("ï»¿Booking,Reference,Appointment,Status"), bookings.text());
        assertEquals(200, status(get("/api/admin/exports/payouts.csv").param("from", "2026-01-01").param("to", "2026-12-31"), FINANCE, null));
        assertEquals(400, status(get("/api/admin/exports/refunds.csv").param("from", "2026-02-01").param("to", "2026-01-01"), FINANCE, null));
        String row = com.nirvana.application.controller.AdminExportController.row(new StringBuilder(), "=HYPERLINK(\"x\")", "a,b", 5).toString();
        assertEquals("\"'=HYPERLINK(\"\"x\"\")\",\"a,b\",5\r\n", row);
    }

    @Test void integrationsBroadcastsAndTheCustomerOverview() throws Exception {
        var status = call(get("/api/admin/integrations"), ADMIN, null);
        assertEquals(200, status.status(), status.text());
        for (String key : List.of("razorpay", "email", "sms", "whatsapp", "google", "firebase"))
            assertTrue(status.text().contains("\"key\":\"" + key + "\""), key);
        assertFalse(status.text().toLowerCase().contains("secret\":"), "no setting values in the answer");

        assertEquals(200, status(get("/api/admin/broadcasts/recipients"), ADMIN, null));
        assertEquals(400, status(post("/api/admin/broadcasts"), ADMIN, Map.of("subject", "Hi", "message", "Hello", "city", "Nowhere-at-all")));
        assertEquals(403, status(post("/api/admin/broadcasts"), SUPPORT, Map.of("subject", "Hi", "message", "Hello")));

        var overview = call(get("/api/admin/users/3/overview"), SUPPORT, null);
        assertEquals(200, overview.status(), overview.text());
        for (String part : List.of("bookings", "counts", "money", "refunds", "reviews", "support", "wallet", "loyaltyPoints", "savedSpas"))
            assertTrue(overview.body().has(part), part);
        assertEquals(404, status(get("/api/admin/users/99999999/overview"), SUPPORT, null));
    }

    @Test void openNowUsesTheSpasHoursAndGuestsSaveTherapists() throws Exception {
        jdbc.update("UPDATE spa SET is_active=1, is_verified=1, kyc_status='APPROVED', suspended_at=NULL WHERE id=1");
        jdbc.update("DELETE FROM spa_working_day WHERE spa_id=1");
        for (String d : List.of("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"))
            jdbc.update("INSERT INTO spa_working_day (spa_id, day_of_week) VALUES (1, ?)", d);
        String name = jdbc.queryForObject("SELECT name FROM spa WHERE id=1", String.class);
        LocalTime now = LocalTime.now(ZoneId.of("Asia/Kolkata"));

        jdbc.update("UPDATE spa SET open_time_local=?, close_time_local=? WHERE id=1",
                java.sql.Time.valueOf(now.minusHours(1).withNano(0)), java.sql.Time.valueOf(now.plusHours(1).withNano(0)));
        em.clear();
        assertTrue(found(name, true), "open now");
        jdbc.update("UPDATE spa SET open_time_local=?, close_time_local=? WHERE id=1",
                java.sql.Time.valueOf(now.plusHours(2).withNano(0)), java.sql.Time.valueOf(now.plusHours(3).withNano(0)));
        em.clear();
        if (now.isBefore(LocalTime.of(20, 30)) && now.isAfter(LocalTime.of(1, 0))) assertFalse(found(name, true), "opens later today");
        assertTrue(found(name, null), "without the filter it's listed");

        Long therapist = jdbc.queryForObject("SELECT MIN(id) FROM therapist WHERE spa_id=1 AND is_active=1", Long.class);
        assertNotNull(therapist);
        jdbc.update("DELETE FROM user_favorite_therapist WHERE user_id=3");
        assertEquals(200, status(put("/api/me/favourites/therapists/" + therapist), GUEST, null));
        assertEquals(200, status(put("/api/me/favourites/therapists/" + therapist), GUEST, null));
        assertEquals(List.of(therapist), json.convertValue(call(get("/api/me/favourites/therapists/ids"), GUEST, null).body(),
                json.getTypeFactory().constructCollectionType(List.class, Long.class)));
        var saved = call(get("/api/me/favourites/therapists"), GUEST, null).body();
        assertEquals(1, saved.size());
        assertEquals(1, saved.get(0).get("spaId").asLong());
        assertEquals(404, status(put("/api/me/favourites/therapists/99999999"), GUEST, null));
        assertEquals(200, status(delete("/api/me/favourites/therapists/" + therapist), GUEST, null));
        assertEquals(0, call(get("/api/me/favourites/therapists"), GUEST, null).body().size());
    }

    @Test void theBellCountsUnreadUpdatesAndTheSpaDirectoryFindsSpas() throws Exception {
        jdbc.update("DELETE FROM notification_log WHERE user_id = 3");
        for (int i = 0; i < 3; i++)
            jdbc.update("""
                    INSERT INTO notification_log (created_at, updated_at, user_id, channel, status, template_code, title, message, destination, version)
                    VALUES (UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), 3, 'EMAIL', 'SENT', 'BOOKING_REMINDER', 'Reminder', 'Booking ref X', 'g@example.test', 0)""");
        assertEquals(3, call(get("/api/notifications/me/unread-count"), GUEST, null).body().get("unread").asInt());
        assertEquals(3, call(post("/api/notifications/me/read-all"), GUEST, null).body().get("marked").asInt());
        em.clear();
        assertEquals(0, call(get("/api/notifications/me/unread-count"), GUEST, null).body().get("unread").asInt());
        assertTrue(call(get("/api/notifications/me"), GUEST, null).text().contains("Reminder"));

        String name = jdbc.queryForObject("SELECT name FROM spa WHERE id = 1", String.class);
        var found = call(get("/api/admin/spa-status").param("q", "1"), SUPPORT, null);
        assertEquals(200, found.status(), found.text());
        assertTrue(found.text().contains(name));
        jdbc.update("UPDATE spa SET kyc_status = 'PENDING', kyc_requested_at = UTC_TIMESTAMP(6) WHERE id = 1");
        assertTrue(call(get("/api/admin/spa-status").param("kyc", "WAITING"), ADMIN, null).text().contains("\"id\":1,"));
        assertEquals(403, status(get("/api/admin/spa-status"), OWNER, null));
    }

    @Test void visitorsGetCityAndTreatmentSuggestionsForTheSearchBox() throws Exception {
        jdbc.update("UPDATE spa SET is_active=1, is_verified=1, kyc_status='APPROVED', city='Suggestville' WHERE id=1");
        var r = call(get("/api/spas/search-options"), null, null);
        assertEquals(200, r.status(), r.text());
        assertTrue(r.text().contains("\"name\":\"Suggestville\""), r.text());
        assertTrue(r.body().get("treatments").isArray());
        assertTrue(mvc.perform(get("/api/spas/search-options")).andReturn().getResponse().getHeader("Cache-Control").contains("max-age=3600"));
    }

    boolean found(String name, Boolean openNow) {
        return search.searchSpas(null, null, null, null, name, null, null, null, null, null, null, null, null,
                null, null, null, "featured", 0, 10, null, openNow).content().stream().anyMatch(s -> s.id() == 1L);
    }
}
