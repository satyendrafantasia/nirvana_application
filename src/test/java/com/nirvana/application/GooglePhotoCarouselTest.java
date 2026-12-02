package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.service.googledata.GooglePhotoPrefetch;
import com.nirvana.application.service.googledata.SpaGoogleEnricher;
import com.sun.net.httpserver.HttpServer;
import io.micrometer.core.instrument.MeterRegistry;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/**
 * The spa photo carousel is served from photo URLs stored in our tables, and Google Places is called
 * as before only for a spa with none; the scrape.do photo collection stores each spa's listing photos once.
 */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class GooglePhotoCarouselTest {

    static final AtomicInteger scrapeCalls = new AtomicInteger();
    static final AtomicInteger placesCalls = new AtomicInteger();
    static final HttpServer fake;
    static final AtomicInteger reviewCalls = new AtomicInteger();
    static final AtomicInteger galleryCalls = new AtomicInteger();
    static volatile boolean galleryFails;
    static volatile boolean emptyGallery;
    static volatile String galleryQuery = "";
    /** Scrape.do returns the listing album marker alongside unrelated Maps content. */
    static final String GALLERY = """
            <html><pre id="nirvana-listing-photos" hidden>
            https://lh5.googleusercontent.com/p/AF1QipGalleryPhotoNumberOne
            https://lh3.googleusercontent.com/gps-cs-s/AC9hVisitorPhotoNumberTwo
            </pre>
            <article data-review-id="review"><img src="https://lh3.googleusercontent.com/p/ReviewOnlyWithListingPath"></article>
            <img src="https://lh5.googleusercontent.com/p/AF1QipGalleryPhotoNumberOne=w1200-h900-k-no">
            <img src="https://lh3.googleusercontent.com/a-/ALV-UjAvatarOfAReviewerXYZ=s40-c">
            <img src="https://lh3.googleusercontent.com/geougc/ReviewPhotoNotInTheGallery=w100"></html>""";
    static volatile String galleryBody = GALLERY;

    static final String PLACE = """
            {"place_results": {"title": "Photo Spa", "place_id": "ChIJphotos", "data_id": "0x9:0x9",
              "thumbnail": "https://lh5.googleusercontent.com/p/cover=w80-h106-k-no",
              "images": [{"title": "All", "thumbnail": "https://lh5.googleusercontent.com/p/cover=w300-h200-k-no"},
                         {"title": "Inside", "thumbnail": "https://lh5.googleusercontent.com/p/room=w80-h106-k-no"},
                         {"title": "Reviews", "thumbnail": "https://lh3.googleusercontent.com/p/OnlyFromReviewCategory"},
                         {"title": "Bad", "thumbnail": "https://evil.example/p.jpg"}]}}""";
    static final String REVIEWS_1 = """
            {"reviews": [{"review_id": "a", "images": ["https://lh3.googleusercontent.com/geougc/r1=w100-h100",
                                                      "https://lh3.googleusercontent.com/geougc/r2=w100-h100"]},
                         {"review_id": "b"}],
             "pagination": {"next_page_token": "P2"}}""";
    static final String REVIEWS_2 = """
            {"reviews": [{"review_id": "c", "images": ["https://lh3.googleusercontent.com/geougc/r3=w100-h100",
                                                      "https://lh3.googleusercontent.com/geougc/r1=w400-h300"]}]}""";

    static {
        try {
            fake = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        fake.createContext("/maps/place", x -> { scrapeCalls.incrementAndGet(); reply(x, PLACE); });
        fake.createContext("/maps/reviews", x -> {
            scrapeCalls.incrementAndGet();
            reviewCalls.incrementAndGet();
            reply(x, x.getRequestURI().getRawQuery().contains("next_page_token=P2") ? REVIEWS_2 : REVIEWS_1);
        });
        fake.createContext("/render", x -> {
            galleryCalls.incrementAndGet();
            galleryQuery = java.net.URLDecoder.decode(x.getRequestURI().getRawQuery(), StandardCharsets.UTF_8);
            if (galleryFails) {
                byte[] b = "{\"message\": \"Target page failed\"}".getBytes(StandardCharsets.UTF_8);
                x.sendResponseHeaders(400, b.length);
                x.getResponseBody().write(b);
                x.close();
            } else {
                reply(x, emptyGallery ? "<html></html>" : galleryBody);
            }
        });
        fake.createContext("/info", x -> reply(x, "{\"RemainingMonthlyRequest\": 500000}"));
        // Google Places (New): place details with the photos field.
        fake.createContext("/places-api/places/", x -> {
            placesCalls.incrementAndGet();
            reply(x, "{\"id\": \"ChIJphotos\", \"photos\": [{\"name\": \"places/ChIJphotos/photos/live1\"}]}");
        });
        fake.start();
    }

    static void reply(com.sun.net.httpserver.HttpExchange x, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().add("Content-Type", "application/json");
        x.getResponseHeaders().add("scrape.do-remaining-credits", "500000");
        x.sendResponseHeaders(200, bytes.length);
        x.getResponseBody().write(bytes);
        x.close();
    }

    @DynamicPropertySource
    static void fakes(DynamicPropertyRegistry r) {
        String base = "http://127.0.0.1:" + fake.getAddress().getPort();
        r.add("scrapedo.token", () -> "test-token");
        r.add("scrapedo.base-url", () -> base + "/maps/");
        r.add("scrapedo.info-url", () -> base + "/info");
        r.add("scrapedo.render-url", () -> base + "/render");
        r.add("google.places.api-key", () -> "test-places-key");
        r.add("google.places.search-base-url", () -> base + "/places-api");
        r.add("google-photos.prefetch.cities", () -> "Gurgaon,Delhi");
        r.add("google-photos.prefetch.requests-per-minute", () -> "60000");
    }

    @AfterAll static void stop() { fake.stop(0); }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired GooglePhotoPrefetch prefetch;
    @Autowired SpaGoogleEnricher enricher;
    @Autowired MeterRegistry meters;

    @BeforeEach void publishedSpa() {
        jdbc.update("UPDATE spa SET google_place_id=NULL WHERE google_place_id='ChIJphotos'");
        jdbc.update("""
                UPDATE spa SET is_active=1, is_verified=1, google_place_id='ChIJphotos', city='Jaipur', latitude=26.91, longitude=75.79
                 WHERE id=1""");
        jdbc.update("DELETE FROM spa_google_profile WHERE spa_id=1");
        jdbc.update("DELETE FROM media_asset WHERE spa_id=1");
        jdbc.update("UPDATE spa SET images=NULL WHERE id=1");
    }

    private void stored(int count, String photosStatus) {
        List<String> urls = new ArrayList<>();
        for (int i = 0; i < count; i++) urls.add("\"https://lh3.googleusercontent.com/p/s" + i + "=w100-h100\"");
        jdbc.update("""
                INSERT INTO spa_google_profile (spa_id, google_place_id, status, attempts, images_json, photos_status, updated_at)
                VALUES (1, 'ChIJphotos', 'DONE', 0, ?, ?, UTC_TIMESTAMP(6))""", count == 0 ? null : "[" + String.join(",", urls) + "]", photosStatus);
    }

    private JsonNode carousel() throws Exception {
        var res = mvc.perform(get("/api/spas/1/google-photos")).andReturn().getResponse();
        assertEquals(200, res.getStatus(), res.getContentAsString());
        return json.readTree(res.getContentAsString(StandardCharsets.UTF_8));
    }

    private double served(String kind, String source) {
        var c = meters.find("nirvana.google.photos.served").tags("kind", kind, "source", source).counter();
        return c == null ? 0 : c.count();
    }

    @Test void storedPhotosAreServedFromTheDatabaseWithoutAskingGoogle() throws Exception {
        stored(2, null);
        int before = placesCalls.get();
        double storedBefore = served("list", "stored");
        JsonNode photos = carousel();
        assertEquals("stored", photos.get("source").asText());
        assertEquals(2, photos.get("photos").size());
        assertEquals("stored-0", photos.at("/photos/0/name").asText());
        assertEquals(before, placesCalls.get(), "Google Places is not asked");
        assertEquals(storedBefore + 1, served("list", "stored"));
    }

    @Test void aStoredCopyOfTheCoverStillAllowsLivePhotos() throws Exception {
        stored(1, "DONE");
        jdbc.update("UPDATE spa SET images=JSON_ARRAY(?) WHERE id=1", "https://lh3.googleusercontent.com/p/s0=w800-h600");
        int before = placesCalls.get();
        assertEquals("places/ChIJphotos/photos/live1", carousel().at("/photos/0/name").asText());
        assertEquals(before + 1, placesCalls.get());
    }

    @Test void anExistingSpaGalleryNeverNeedsALiveLookup() throws Exception {
        jdbc.update("UPDATE spa SET images=JSON_ARRAY(?,?) WHERE id=1", "https://lh3.googleusercontent.com/p/s0=w800-h600", "/room.jpg");
        int before = placesCalls.get();
        assertEquals(0, carousel().get("photos").size());
        stored(2, "DONE");
        var additional = carousel().get("photos");
        assertEquals(1, additional.size());
        assertEquals("stored-1", additional.get(0).get("name").asText());
        assertEquals(before, placesCalls.get());
    }

    @Test void aSpaWithNoStoredPhotosCallsGoogleAsBefore() throws Exception {
        int before = placesCalls.get();
        double googleBefore = served("list", "google");
        JsonNode photos = carousel();
        assertFalse(photos.has("source"), "Google's answer is passed on as it is");
        assertEquals("places/ChIJphotos/photos/live1", photos.at("/photos/0/name").asText());
        assertEquals(before + 1, placesCalls.get());
        assertEquals(googleBefore + 1, served("list", "google"));
        // Google's answer is not stored, and the call leaves nothing behind.
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM spa_google_profile WHERE spa_id=1", Integer.class));
    }

    @Test void aSpaWhoseListingHadNoPhotosCallsGoogle() throws Exception {
        stored(0, "DONE");
        int before = placesCalls.get();
        carousel();
        assertEquals(before + 1, placesCalls.get());
    }

    @Test void reviewsStillComeFromGoogleWhenAskedForWithPhotos() throws Exception {
        stored(6, "DONE");
        int before = placesCalls.get();
        mvc.perform(get("/api/spas/1/google-photos").param("includeReviews", "true")).andReturn();
        assertEquals(before + 1, placesCalls.get());
    }

    @Test void collectsTheListingPhotosOfASpaInAConfiguredCityOnceAndServesThem() throws Exception {
        assertFalse(prefetch.pending(100000).contains(1L), "Jaipur is not a configured city");
        jdbc.update("UPDATE spa SET city=' gurugram ', latitude=NULL, longitude=NULL WHERE id=1");
        assertTrue(prefetch.pending(100000).contains(1L), "Gurgaon is another name for Gurugram");
        // Photos stored by an older run, taken from reviews, are replaced by the listing's own.
        jdbc.update("""
                INSERT INTO spa_google_profile (spa_id, google_place_id, status, attempts, images_json, updated_at)
                VALUES (1, 'ChIJphotos', 'DONE', 0, '["https://lh3.googleusercontent.com/geougc/old=w100-h100"]', UTC_TIMESTAMP(6))""");

        int before = scrapeCalls.get(), reviewsBefore = reviewCalls.get(), galleriesBefore = galleryCalls.get();
        galleryFails = false;
        prefetch.prefetch(1);
        assertEquals(1, scrapeCalls.get() - before, "one place call (10 credits)");
        assertEquals(1, galleryCalls.get() - galleriesBefore, "and one rendered gallery page");
        assertTrue(galleryQuery.contains("url=https://www.google.com/maps/place/?q=place_id:ChIJphotos"), galleryQuery);
        assertTrue(galleryQuery.contains("render=true") && galleryQuery.contains("super=true") && galleryQuery.contains("geoCode=in"), galleryQuery);
        assertTrue(galleryQuery.contains("heroHeaderImage"), "opens the gallery: " + galleryQuery);
        assertEquals(reviewsBefore, reviewCalls.get(), "review photos are not collected");
        var p = jdbc.queryForMap("SELECT photos_status, photos_fetched_at, images_json FROM spa_google_profile WHERE spa_id=1");
        assertEquals("DONE", p.get("photos_status"));
        assertNotNull(p.get("photos_fetched_at"));
        JsonNode images = json.readTree((String) p.get("images_json"));
        // The cover (also listed at another size) and the room, then the gallery's two photos (one listed twice);
        // the non-Google image, the reviewer's avatar and the review photo are left out.
        assertEquals(List.of("https://lh5.googleusercontent.com/p/cover=w80-h106-k-no", "https://lh5.googleusercontent.com/p/room=w80-h106-k-no",
                        "https://lh5.googleusercontent.com/p/AF1QipGalleryPhotoNumberOne",
                        "https://lh3.googleusercontent.com/gps-cs-s/AC9hVisitorPhotoNumberTwo"),
                json.convertValue(images, List.class));
        assertFalse(prefetch.pending(100000).contains(1L), "a collected spa is not paid for again");

        // Collecting again (e.g. after a refresh) gives the same photos, nothing twice.
        prefetch.prefetch(1);
        assertEquals(images, json.readTree(jdbc.queryForObject("SELECT images_json FROM spa_google_profile WHERE spa_id=1", String.class)));

        // The details collector keeps the gallery photos and leaves out the ones in reviews.
        enricher.enrich(1);
        assertEquals(images, json.readTree(jdbc.queryForObject("SELECT images_json FROM spa_google_profile WHERE spa_id=1", String.class)));

        // Served from storage, Google is not asked.
        int places = placesCalls.get();
        JsonNode photos = carousel();
        assertEquals("stored", photos.get("source").asText());
        assertEquals(4, photos.get("photos").size());
        assertEquals(places, placesCalls.get());
    }

    @Test void aLargeAlbumIsSavedAndServedWithoutPaidPaginationOrAPlacesFallback() throws Exception {
        List<String> album = java.util.stream.IntStream.range(0, 12)
                .mapToObj(i -> "https://lh3.googleusercontent.com/grass-cs/TattvaListingPhotoNumber" + i).toList();
        int renders = galleryCalls.get(), places = placesCalls.get();
        try {
            galleryBody = "<pre id=\"nirvana-listing-photos\" hidden>" + String.join("\n", album) + "</pre>";
            prefetch.prefetch(1);
        } finally {
            galleryBody = GALLERY;
        }
        List<?> images = json.readValue(jdbc.queryForObject(
                "SELECT images_json FROM spa_google_profile WHERE spa_id=1", String.class), List.class);
        assertEquals(album, images.subList(2, images.size())); // two structured listing tiles precede the album
        assertEquals(1, galleryCalls.get() - renders);
        JsonNode response = carousel();
        assertEquals("stored", response.path("source").asText());
        assertEquals(images.size(), response.path("photos").size());
        assertEquals(places, placesCalls.get());
    }

    @Test void aGalleryThatFailsKeepsTheListingPhotos() throws Exception {
        jdbc.update("UPDATE spa SET city='Gurugram' WHERE id=1");
        galleryFails = true;
        try {
            prefetch.prefetch(1);
        } finally {
            galleryFails = false;
        }
        var p = jdbc.queryForMap("SELECT photos_status, images_json FROM spa_google_profile WHERE spa_id=1");
        assertEquals("PENDING", p.get("photos_status"));
        assertEquals(2, json.readTree((String) p.get("images_json")).size());
    }

    @Test void aFailedOrEmptyRefreshPreservesEveryPreviousSlideAndItsLastSuccessTime() {
        stored(6, "DONE");
        jdbc.update("UPDATE spa_google_profile SET photos_fetched_at='2025-01-01 10:00:00' WHERE spa_id=1");
        String snapshot = "SELECT images_json, photos_fetched_at FROM spa_google_profile WHERE spa_id=1";
        var before = jdbc.queryForMap(snapshot);
        try {
            galleryFails = true;
            prefetch.prefetch(1);
            assertEquals(before, jdbc.queryForMap(snapshot));
            galleryFails = false;
            emptyGallery = true;
            prefetch.prefetch(1);
            assertEquals(before, jdbc.queryForMap(snapshot));
            assertEquals(2, jdbc.queryForObject("SELECT photo_attempts FROM spa_google_profile WHERE spa_id=1", Integer.class));
        } finally {
            galleryFails = false;
            emptyGallery = false;
        }
        String error = "SELECT last_error FROM spa_google_profile WHERE spa_id=1";
        assertEquals("No usable gallery photos", jdbc.queryForObject(error, String.class));
        prefetch.prefetch(1);
        assertEquals("DONE", jdbc.queryForObject("SELECT photos_status FROM spa_google_profile WHERE spa_id=1", String.class));
        assertNull(jdbc.queryForObject(error, String.class));
    }

    @Test void aSuccessfulPhotoRefreshPreservesAnUnrelatedCollectorError() {
        stored(2, "DONE");
        jdbc.update("UPDATE spa_google_profile SET last_error='Review lookup failed' WHERE spa_id=1");
        prefetch.prefetch(1);
        assertEquals("Review lookup failed", jdbc.queryForObject(
                "SELECT last_error FROM spa_google_profile WHERE spa_id=1", String.class));
    }

    @Test void aSpaInAConfiguredCityIsFoundByPosition() {
        jdbc.update("UPDATE spa SET city='Somewhere', latitude=28.6139, longitude=77.2090 WHERE id=1");
        assertTrue(prefetch.pending(100000).contains(1L));
    }

    @Test void citiesAreWorkedThroughInTheConfiguredOrder() {
        // A second spa, copied from the first.
        long other = 990001;
        jdbc.update("UPDATE spa SET google_place_id=NULL WHERE google_place_id='ChIJorder'");
        jdbc.update("CREATE TEMPORARY TABLE spa_copy AS SELECT * FROM spa WHERE id=1");
        jdbc.update("UPDATE spa_copy SET id=?, spa_manager_id=NULL, google_place_id='ChIJorder', city='Gurgaon', rating_count=0, latitude=NULL, longitude=NULL", other);
        jdbc.update("INSERT INTO spa SELECT * FROM spa_copy");
        jdbc.update("DROP TEMPORARY TABLE spa_copy");
        jdbc.update("UPDATE spa SET city='Delhi', rating_count=100000 WHERE id=1");
        List<Long> queue = prefetch.pending(100000);
        assertTrue(queue.indexOf(other) >= 0 && queue.indexOf(1L) > queue.indexOf(other),
                "Gurgaon (first on the list) goes before Delhi, however reviewed: " + queue);
    }

    @Test void aListingGoogleDoesNotHaveIsNotTriedAgain() {
        jdbc.update("UPDATE spa SET city='Delhi' WHERE id=1");
        jdbc.update("""
                INSERT INTO spa_google_profile (spa_id, google_place_id, status, attempts, updated_at)
                VALUES (1, 'ChIJphotos', 'NOT_FOUND', 1, UTC_TIMESTAMP(6))""");
        assertFalse(prefetch.pending(100000).contains(1L));
    }

    @Test void theAdminScreenShowsProgressAndWhereRequestsWereServedFrom() {
        var status = prefetch.status();
        assertEquals(List.of("Gurgaon", "Delhi"), status.cities());
        assertEquals(10, status.workers(), "scrape.do's 10 parallel requests by default");
        assertNotNull(status.serving());
    }
}
