package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.security.UserPrincipal;
import com.nirvana.application.service.googledata.LeadHarvester;
import com.nirvana.application.service.googledata.SpaGoogleEnricher;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * The Google data collector against a stand-in for scrape.do: a listed spa's details and newest
 * reviews are stored and served on its page, and a city search page adds only spas as leads.
 */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class GoogleDataCollectorTest {

    static final AtomicInteger calls = new AtomicInteger();
    static final HttpServer fake;

    static {
        try {
            fake = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        fake.createContext("/maps/place", x -> reply(x, GoogleDataCollectorTest.PLACE));
        fake.createContext("/maps/reviews", x -> {
            var params = List.of(x.getRequestURI().getRawQuery().split("&"));
            if (!params.contains("sort_by=newest")) {
                x.sendResponseHeaders(400, -1);
                x.close();
                return;
            }
            reply(x, params.contains("next_page_token=PAGE2") ? GoogleDataCollectorTest.REVIEWS_2 : GoogleDataCollectorTest.REVIEWS_1);
        });
        fake.createContext("/maps/search", x -> reply(x, GoogleDataCollectorTest.SEARCH));
        fake.createContext("/info", x -> reply(x, "{\"RemainingMonthlyRequest\": 123456}"));
        fake.start();
    }

    static void reply(com.sun.net.httpserver.HttpExchange x, String body) throws IOException {
        assertTrue(x.getRequestURI().getQuery().contains("token=test-token"), "the token is sent");
        calls.incrementAndGet();
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().add("Content-Type", "application/json");
        x.getResponseHeaders().add("scrape.do-remaining-credits", "200000");
        x.sendResponseHeaders(200, bytes.length);
        x.getResponseBody().write(bytes);
        x.close();
    }

    @DynamicPropertySource
    static void scrapeDo(DynamicPropertyRegistry r) {
        String base = "http://127.0.0.1:" + fake.getAddress().getPort();
        r.add("scrapedo.token", () -> "test-token");
        r.add("scrapedo.base-url", () -> base + "/maps/");
        r.add("scrapedo.info-url", () -> base + "/info");
    }

    @AfterAll static void stop() { fake.stop(0); }

    static final String PLACE = """
            {"place_results": {"title": "Fixture Spa", "place_id": "ChIJfixture", "data_id": "0x1:0x2", "data_cid": "1234567",
              "rating": "4.6", "reviews": "88", "type": ["Massage spa", "Day spa"], "phone": "098765 43210",
              "website": "https://fixture.example", "plus_code": "VQX4+F7 Jaipur",
              "hours": [{"monday": "10 am-9 pm"}], "extensions": [{"amenities": ["Free parking"]}],
              "rating_summary": [{"stars": 5, "amount": 70}],
              "images": [{"title": "All", "thumbnail": "https://lh5.googleusercontent.com/p/listing=w80-h106-k-no"},
                         {"title": "Bad", "thumbnail": "https://evil.example/x.jpg"}]}}""";
    static final String REVIEWS_1 = """
            {"topics": [{"keyword": "staff", "mentions": 4, "id": "t1"}],
             "reviews": [
              {"review_id": "r-new", "rating": "5", "date": "a week ago", "iso_date": "2026-11-20T10:00:00Z",
               "snippet": "Lovely massage", "extracted_snippet": {"original": "Lovely massage"}, "likes": "2",
               "images": ["https://lh3.googleusercontent.com/p/one=w100-h100", "https://evil.example/x.jpg"],
               "user": {"name": "Asha", "link": "https://www.google.com/maps/contrib/1", "thumbnail": "https://lh3.googleusercontent.com/a/u1", "reviews": 3},
               "response": {"date": "a week ago", "snippet": "Thank you!", "iso_date": "2026-11-21T10:00:00Z"}},
              {"review_id": "r-old", "rating": "3", "date": "2 years ago", "iso_date": "2024-11-01T10:00:00Z",
               "snippet": "Okay", "user": {"name": "Ravi"}},
              {"review_id": "r-3", "rating": "4", "iso_date": "2024-10-01T10:00:00Z", "snippet": "Fine", "user": {"name": "A"}},
              {"review_id": "r-4", "rating": "4", "iso_date": "2024-09-01T10:00:00Z", "snippet": "Fine", "user": {"name": "B"}},
              {"review_id": "r-5", "rating": "4", "iso_date": "2024-08-01T10:00:00Z", "snippet": "Fine", "user": {"name": "C"}},
              {"review_id": "r-6", "rating": "4", "iso_date": "2024-07-01T10:00:00Z", "snippet": "Fine", "user": {"name": "D"}}],
             "pagination": {"next_page_token": "PAGE2"}}""";
    static final String REVIEWS_2 = """
            {"reviews": [{"review_id": "r-mid", "rating": "4", "date": "5 months ago", "iso_date": "2026-06-01T10:00:00Z",
               "snippet": "Good", "user": {"name": "Meera"}}]}""";
    static final String SEARCH = """
            {"local_results": [
              {"title": "Fixture Harvest Spa One", "place_id": "ChIJharvest1", "data_cid": "990000000001", "type": "Massage spa",
               "address": "Sector 1, Fixtureville, Rajasthan 302001", "rating": 4.5, "reviews": 10,
               "gps_coordinates": {"latitude": 26.91, "longitude": 75.81}},
              {"title": "Fixture Ayurveda", "place_id": "ChIJharvest2", "data_cid": "990000000002", "type": "Ayurvedic clinic",
               "address": "Sector 2, Fixtureville, Rajasthan 302001", "gps_coordinates": {"latitude": 26.93, "longitude": 75.83}},
              {"title": "Fixture Hair Studio", "place_id": "ChIJharvest3", "data_cid": "990000000003", "type": "Hair salon",
               "address": "Sector 3, Fixtureville, Rajasthan 302001"}]}""";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired SpaGoogleEnricher enricher;
    @Autowired LeadHarvester harvester;

    static final UsernamePasswordAuthenticationToken ADMIN;
    static {
        var p = new UserPrincipal(1L, "admin", "admin@example.test", "", true, List.of(new SimpleGrantedAuthority("ROLE_PLATFORM_ADMIN")));
        ADMIN = new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    @Test void storesASpasDetailsAndNewestReviewsAndServesThemOnItsPage() throws Exception {
        jdbc.update("UPDATE spa SET google_place_id=NULL WHERE google_place_id='ChIJfixture'");
        jdbc.update("UPDATE spa SET is_active=1, is_verified=1, kyc_status='APPROVED', google_place_id='ChIJfixture' WHERE id=1");
        jdbc.update("DELETE FROM spa_google_profile WHERE spa_id=1");
        assertTrue(enricher.pending(100000).contains(1L));

        int before = calls.get();
        enricher.enrich(1);
        assertEquals(2, calls.get() - before, "the listing and one page of reviews");

        Map<String, Object> p = jdbc.queryForMap("SELECT * FROM spa_google_profile WHERE spa_id=1");
        assertEquals("DONE", p.get("status"));
        assertEquals("0x1:0x2", p.get("google_data_id"));
        assertEquals(88, ((Number) p.get("review_count")).intValue());
        assertTrue(((String) p.get("amenities_json")).contains("Free parking"));
        assertTrue(((String) p.get("topics_json")).contains("staff"));
        JsonNode images = json.readTree((String) p.get("images_json"));
        assertEquals(List.of("https://lh5.googleusercontent.com/p/listing=w80-h106-k-no"), List.of(images.get(0).asText()));
        assertEquals(1, images.size(), "only the listing's Google-hosted images; review photos are not kept");
        assertEquals("DONE", p.get("photos_status"), "the photo collection need not pay for this spa again");
        assertFalse(enricher.pending(100000).contains(1L));

        assertEquals(5, jdbc.queryForObject("SELECT COUNT(*) FROM spa_google_review WHERE spa_id=1", Integer.class), "only the 5 newest");
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM spa_google_review WHERE spa_id=1 AND review_id='r-6'", Integer.class));
        assertEquals("Thank you!", jdbc.queryForObject("SELECT owner_reply FROM spa_google_review WHERE spa_id=1 AND review_id='r-new'", String.class));

        // Collecting again updates rather than duplicates.
        enricher.enrich(1);
        assertEquals(5, jdbc.queryForObject("SELECT COUNT(*) FROM spa_google_review WHERE spa_id=1", Integer.class));

        var res = mvc.perform(get("/api/spas/1/google-reviews")).andReturn().getResponse();
        assertEquals(200, res.getStatus());
        JsonNode page = json.readTree(res.getContentAsString(StandardCharsets.UTF_8));
        assertEquals("stored", page.get("source").asText());
        assertEquals(5, page.get("reviews").size());
        assertEquals(List.of("stored/r-new", "stored/r-old", "stored/r-3"),
                List.of(page.at("/reviews/0/name").asText(), page.at("/reviews/1/name").asText(), page.at("/reviews/2/name").asText()));
        assertEquals("Lovely massage", page.at("/reviews/0/text/text").asText());
        assertEquals("Asha", page.at("/reviews/0/authorAttribution/displayName").asText());
        assertEquals(88, page.get("userRatingCount").asInt());

        JsonNode photos = json.readTree(mvc.perform(get("/api/spas/1/google-photos")).andReturn().getResponse().getContentAsString());
        assertEquals("stored-0", photos.at("/photos/0/name").asText());
        assertEquals(404, mvc.perform(get("/api/spas/1/google-photos/stored-9/image")).andReturn().getResponse().getStatus());
    }

    @Test void aCitySearchPageAddsOnlySpasAsLeads() throws Exception {
        jdbc.update("DELETE FROM spa_lead WHERE google_cid IN ('990000000001','990000000002','990000000003')");
        jdbc.update("DELETE FROM lead_harvest_page WHERE city='Fixtureville'");
        jdbc.update("""
                INSERT INTO lead_harvest_page (city, keyword, latitude, longitude, page_start, status, attempts, created_at)
                VALUES ('Fixtureville', 'spa', 26.9, 75.8, 0, 'PENDING', 0, UTC_TIMESTAMP(6))""");
        var page = harvester.pending(100000).stream().filter(x -> x.city().equals("Fixtureville")).findFirst().orElseThrow();
        harvester.fetch(page, false);

        assertEquals(List.of("990000000001", "990000000002"),
                jdbc.queryForList("SELECT google_cid FROM spa_lead WHERE google_cid LIKE '99000000000%' ORDER BY google_cid", String.class));
        Map<String, Object> row = jdbc.queryForMap("SELECT status, results, spa_results, leads_created FROM lead_harvest_page WHERE id=?", page.id());
        assertEquals("DONE", row.get("status"));
        assertEquals(3, ((Number) row.get("results")).intValue());
        assertEquals(2, ((Number) row.get("leads_created")).intValue());
        // Not a full page of 20, so no next page is queued.
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM lead_harvest_page WHERE city='Fixtureville'", Integer.class));
    }

    @Test void newSpasFoundOnAPageAreListedStraightAway() {
        jdbc.update("DELETE FROM spa_lead WHERE google_cid IN ('990000000001','990000000002','990000000003')");
        jdbc.update("DELETE FROM lead_harvest_page WHERE city='Fixtureville'");
        jdbc.update("""
                INSERT INTO lead_harvest_page (city, keyword, latitude, longitude, page_start, status, attempts, created_at)
                VALUES ('Fixtureville', 'massage', 26.9, 75.8, 0, 'PENDING', 0, UTC_TIMESTAMP(6))""");
        var page = harvester.pending(100000).stream().filter(x -> x.city().equals("Fixtureville")).findFirst().orElseThrow();
        harvester.fetch(page, true);

        var listed = jdbc.queryForList("""
                SELECT s.name, s.is_active, s.booking_mode FROM spa_lead l JOIN spa s ON s.id = l.spa_id
                 WHERE l.google_cid IN ('990000000001','990000000002') ORDER BY s.name""");
        assertEquals(2, listed.size(), "both spas on the page are listed");
        assertEquals("Fixture Ayurveda", listed.get(0).get("name"));
        assertEquals("INSTANT", listed.get(0).get("booking_mode"));
        assertEquals(2, jdbc.queryForObject("SELECT spas_onboarded FROM lead_harvest_page WHERE id=?", Integer.class, page.id()));
        // Listed with a Google Place ID, so their details and reviews are collected later.
        assertTrue(jdbc.queryForObject("SELECT COUNT(*) FROM spa WHERE google_place_id IN ('ChIJharvest1','ChIJharvest2')", Integer.class) == 2);
    }

    @Test void adminsStartPauseAndWatchIt() throws Exception {
        var status = json.readTree(mvc.perform(get("/api/admin/google-data").with(authentication(ADMIN))).andReturn().getResponse().getContentAsString());
        assertTrue(status.get("configured").asBoolean());
        assertEquals(123456, status.get("credits").asInt());
        assertEquals(200, mvc.perform(post("/api/admin/google-data/start").with(authentication(ADMIN))
                .contentType("application/json").content("{\"creditFloor\": 5000, \"autoOnboard\": false}")).andReturn().getResponse().getStatus());
        assertEquals(0, jdbc.queryForObject("SELECT auto_onboard FROM google_data_job WHERE id=1", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT running FROM google_data_job WHERE id=1", Integer.class));
        assertEquals(5000, jdbc.queryForObject("SELECT credit_floor FROM google_data_job WHERE id=1", Integer.class));
        mvc.perform(post("/api/admin/google-data/pause").with(authentication(ADMIN)));
        assertEquals(0, jdbc.queryForObject("SELECT running FROM google_data_job WHERE id=1", Integer.class));

        var guest = new UserPrincipal(3L, "g", "g@example.test", "", true, List.of(new SimpleGrantedAuthority("ROLE_USER")));
        assertEquals(403, mvc.perform(get("/api/admin/google-data")
                .with(authentication(new UsernamePasswordAuthenticationToken(guest, null, guest.getAuthorities())))).andReturn().getResponse().getStatus());
    }

    @Test void aliasPreviewMatchesOnlyTheRequestedQueueAndKeepsTheJobPaused() throws Exception {
        harvester.plan();
        jdbc.update("UPDATE google_data_job SET running=0 WHERE id=1");
        String request = "{\"city\":\" Gurgaon \",\"areaKm\":4}";
        int before = calls.get();
        var response = mvc.perform(post("/api/admin/google-data/preview").with(authentication(ADMIN))
                .contentType("application/json").content(request)).andReturn().getResponse();
        assertEquals(200, response.getStatus());
        var preset = json.readTree(response.getContentAsString());
        assertEquals("Gurugram", preset.get("name").asText());
        assertEquals(10, preset.get("radiusKm").asInt());
        assertEquals(58, preset.get("pagesQueued").asInt());
        var small = harvester.preview("Gurgaon", 1d, 4d, false);
        assertEquals(2, small.pagesQueued());
        var imported = harvester.importCity("Gurgaon", 1d, 4d, false, false, small.pagesQueued());
        var selected = harvester.pending(1000, true);
        assertEquals(small.pagesQueued(), imported.pagesQueued());
        assertEquals(2, selected.size());
        assertTrue(selected.stream().allMatch(p -> p.city().equals("Gurugram") && p.lat() == 28.4595 && p.lng() == 77.0466));
        assertEquals(56, jdbc.queryForObject("SELECT COUNT(*) FROM lead_harvest_page WHERE city='Gurugram' AND priority=0", Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT running FROM google_data_job WHERE id=1", Integer.class));
        assertEquals(before, calls.get());
    }

    @Test void denseImportAddsCloserZoomAtPreviouslyCompletedCentres() {
        harvester.plan();
        jdbc.update("UPDATE lead_harvest_page SET status='DONE' WHERE city='Gurugram'");
        assertEquals(0, harvester.preview("Gurgaon", 1d, 4d, false).pagesQueued());
        var dense = harvester.preview("Gurgaon", 1d, 2d, false);
        var imported = harvester.importCity("Gurugram", 1d, 2d, false, false, dense.pagesQueued());
        assertEquals(dense.pagesQueued(), imported.pagesAdded());
        assertEquals(2, jdbc.queryForObject("""
                SELECT COUNT(*) FROM lead_harvest_page WHERE city='Gurugram' AND latitude=28.4595 AND longitude=77.0466
                AND effective_zoom=15 AND status='PENDING' AND priority>0""", Integer.class));
        assertEquals(2, jdbc.queryForObject("""
                SELECT COUNT(*) FROM lead_harvest_page WHERE city='Gurugram' AND latitude=28.4595 AND longitude=77.0466
                AND effective_zoom=14 AND status='DONE'""", Integer.class));
    }

    @Test void rejectedRescanPreservesQueueAndValidRescanOnlyResetsItsOwnPages() throws Exception {
        harvester.plan();
        jdbc.update("UPDATE lead_harvest_page SET status='DONE', attempts=1 WHERE city='Gurugram'");
        jdbc.update("""
                INSERT INTO lead_harvest_page(city,keyword,latitude,longitude,page_start,status,attempts,created_at)
                VALUES ('Gurugram','spa',28.4595,77.0466,20,'PENDING',0,UTC_TIMESTAMP(6)),
                       ('Gurugram','spa',28.55,77.04,20,'DONE',2,UTC_TIMESTAMP(6))""");
        String snapshot = "SELECT id,status,attempts,priority FROM lead_harvest_page WHERE city='Gurugram' ORDER BY id";
        var original = jdbc.queryForList(snapshot);
        for (var invalid : List.of(Map.entry("80", 400), Map.entry("1", 409))) {
            String body = "{\"city\":\"Gurgaon\",\"again\":true,\"expectedPages\":999,\"radiusKm\":" + invalid.getKey() + "}";
            var res = mvc.perform(post("/api/admin/google-data/import").with(authentication(ADMIN))
                    .contentType("application/json").content(body)).andReturn().getResponse();
            assertEquals(invalid.getValue(), res.getStatus());
            assertEquals(original, jdbc.queryForList(snapshot));
        }
        assertEquals(1, harvester.preview("Gurgaon", 1d, 4d, false).pagesQueued(), "existing continuation");
        var rescan = harvester.preview("Gurgaon", 1d, 4d, true);
        assertEquals(2, rescan.pagesQueued());
        harvester.importCity("Gurgaon", 1d, 4d, false, true, rescan.pagesQueued());
        assertEquals(2, harvester.pending(100, true).size());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM lead_harvest_page WHERE city='Gurugram' AND page_start=20 AND status='DONE' AND attempts=2", Integer.class));
    }

    @Test void anyPlaceCanBeImportedAndIsFoundOnTheMapOnce() throws Exception {
        jdbc.update("DELETE FROM lead_harvest_city WHERE name='Fixture Nagar'");
        int before = calls.get();
        var customPreview = harvester.preview("Fixture Nagar", 3d, 3d, false);
        assertTrue(customPreview.needsLookup());
        assertEquals(before, calls.get());
        var res = mvc.perform(post("/api/admin/google-data/import").with(authentication(ADMIN)).contentType("application/json")
                .content("{\"city\": \"Fixture Nagar\", \"radiusKm\": 3, \"areaKm\": 3}")).andReturn().getResponse();
        assertEquals(200, res.getStatus(), res.getContentAsString());
        assertEquals(1, calls.get() - before, "one search finds where the place is");
        JsonNode body = json.readTree(res.getContentAsString());
        assertFalse(body.get("listed").asBoolean());
        assertEquals(customPreview.pagesQueued(), body.get("pagesQueued").asInt());
        assertEquals(26.92, body.get("lat").asDouble(), 0.02);
        assertEquals(1, jdbc.queryForObject("SELECT running FROM google_data_job WHERE id=1", Integer.class));

        // Importing it again doesn't pay to find it again.
        before = calls.get();
        harvester.importCity("Fixture Nagar", null, 4.0, true, false, null);
        assertEquals(0, calls.get() - before);

        JsonNode cities = json.readTree(mvc.perform(get("/api/admin/google-data/cities").with(authentication(ADMIN)))
                .andReturn().getResponse().getContentAsString());
        JsonNode nagar = null;
        for (JsonNode c : cities) if (c.get("name").asText().equals("Fixture Nagar")) nagar = c;
        assertNotNull(nagar);
        assertTrue(nagar.get("custom").asBoolean());
        assertTrue(nagar.get("pagesPending").asInt() > 0);
        assertTrue(cities.size() >= LeadHarvester.CITIES.size());

        // Its spas' details are collected afterwards.
        jdbc.update("UPDATE spa SET google_place_id=NULL WHERE google_place_id='ChIJnagar'");
        jdbc.update("UPDATE spa SET is_active=1, google_place_id='ChIJnagar', latitude=26.92, longitude=75.82 WHERE id=1");
        jdbc.update("DELETE FROM spa_google_profile WHERE spa_id=1");
        assertTrue(enricher.pendingNear(harvester.detailAreas(), 100).contains(1L));
        jdbc.update("UPDATE spa SET latitude=12.97, longitude=77.59 WHERE id=1");
        assertFalse(enricher.pendingNear(harvester.detailAreas(), 100).contains(1L), "spas elsewhere wait for the all-cities run");

        assertEquals(400, mvc.perform(post("/api/admin/google-data/import").with(authentication(ADMIN)).contentType("application/json")
                .content("{\"city\": \"\"}")).andReturn().getResponse().getStatus());
    }

    @Test void citiesAreCoveredByAGridAndOnlySpasCount() {
        var delhi = LeadHarvester.CITIES.stream().filter(c -> c.name().equals("Delhi")).findFirst().orElseThrow();
        int points = 0;
        for (var c : LeadHarvester.CITIES) points += harvesterGrid(c);
        assertTrue(harvesterGrid(delhi) > 40, "a tier 1 city gets many points");
        assertEquals(LeadHarvester.CITIES.size(), LeadHarvester.CITIES.stream().map(LeadHarvester.City::name).distinct().count(),
                "each city is listed once");
        // Two keywords per point: the first pages alone must fit well inside one month's credits.
        assertTrue(points * 2 < 8000, "first pages planned: " + points * 2);
    }

    private static int harvesterGrid(LeadHarvester.City c) {
        try {
            var m = LeadHarvester.class.getDeclaredMethod("grid", LeadHarvester.City.class);
            m.setAccessible(true);
            return ((List<?>) m.invoke(null, c)).size();
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}
