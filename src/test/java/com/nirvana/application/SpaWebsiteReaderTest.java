package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.service.website.SiteFetcher;
import com.nirvana.application.service.website.SpaWebsiteReader;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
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
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/**
 * The spa website reader reads a spa's own website (home page and the pages about prices, plans and
 * contact, as robots.txt allows), has Claude record what it says, and the spa page shows it.
 */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class SpaWebsiteReaderTest {

    static final HttpServer fake;
    static final Map<String, Integer> pageHits = new ConcurrentHashMap<>();
    static final List<String> claudeRequests = new CopyOnWriteArrayList<>();
    static final List<String> claudeBetas = new CopyOnWriteArrayList<>();
    static volatile String claudeAnswer;

    static final String HOME = """
            <html><head><title>Lotus Spa Gurugram</title><style>.x{color:red}</style><script>var tracking = 1;</script>
            <meta property="og:image" content="https://cdn.lotusspa.example/share.jpg"></head>
            <body><img src="img/logo.png"><img src="data:image/gif;base64,R0lG" data-src="img/room one.jpg" alt="Room">
            <img src="img/pixel.jpg" width="1" height="1"><img src="img/badge.svg"><img src="http://cdn.lotusspa.example/steam.jpg">
            <nav><a href="/our-prices">Prices</a> <a href="contact.html">Contact us</a> <a href="/private/staff">Staff area</a>
            <a href="/gallery.jpg">Photos</a> <a href="https://elsewhere.example/prices">Partner prices</a>
            <a href="tel:+919810000000">Call</a> <a href="https://wa.me/919810000000">WhatsApp</a></nav>
            <h1>Lotus Spa</h1><p>Thai &amp; Balinese massages in Sector 29.</p>
            <script type="application/ld+json">{"@type":"DaySpa","telephone":"+91 98100 00000"}</script></body></html>""";
    static final String PRICES = """
            <html><body><h1>Our prices</h1><table><tr><td>Swedish massage 60 min</td><td>&#8377;2,499</td></tr>
            <tr><td>Swedish massage 90 min</td><td>&#8377;3,299</td></tr></table>
            <h2>Gold membership</h2><p>10 massages, valid 12 months: &#8377;15,000</p></body></html>""";
    static final String CONTACT = "<html><body><p>Call +91 98100 00000 or write to hello@lotusspa.example. Open 10 am to 9 pm daily.</p></body></html>";

    static String answer(boolean isThisSpa) {
        return """
                {"isThisSpa": %s, "summary": "Thai and Balinese massages in Sector 29.",
                 "services": [{"name": "Swedish massage", "category": "Massage", "duration": "60 min", "price": "₹2,499", "description": ""},
                              {"name": "Swedish massage", "category": "Massage", "duration": "90 min", "price": "₹3,299", "description": ""},
                              {"name": "", "category": "Massage", "duration": "", "price": "₹1", "description": "nameless, dropped"}],
                 "memberships": [{"name": "Gold membership", "price": "₹15,000", "validity": "12 months", "includes": "10 massages"}],
                 "packages": [],
                 "offers": [{"title": "Monsoon offer", "discount": "20%% off", "code": "RAIN20", "validFrom": "2020-06-01", "validUntil": "2099-09-30", "conditions": "Weekdays only"},
                            {"title": "Diwali offer", "discount": "15%% off", "code": "", "validFrom": "", "validUntil": "2020-11-15", "conditions": ""},
                            {"title": "Couples spa", "discount": "", "code": "", "validFrom": "", "validUntil": "next month", "conditions": ""}],
                 "therapists": {"genders": ["female", "robot"], "crossGender": "Female therapists only for women", "notes": ""},
                 "facilities": ["Steam room", "Shower", "Shower"],
                 "policies": {"cancellation": "Free up to 4 hours before", "advanceBooking": "", "gst": "maybe", "ageLimit": "18+", "other": ["Arrive 10 minutes early"]},
                 "paymentMethods": ["UPI", "Cards"],
                 "giftCards": {"available": "yes", "details": "Vouchers from ₹1,000"},
                 "homeService": {"available": "no", "areas": "", "details": ""},
                 "contact": {"phones": ["+91 98100 00000", "+91 98100 00000"], "emails": ["hello@lotusspa.example"],
                             "whatsapp": "https://wa.me/919810000000", "address": "",
                             "bookingUrl": "javascript:alert(1)", "instagram": "instagram.com/lotusspa", "facebook": ""},
                 "hours": ["Daily 10 am – 9 pm"]}""".formatted(isThisSpa);
    }

    static {
        try {
            fake = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        fake.createContext("/site/", x -> {
            String path = x.getRequestURI().getPath().substring("/site".length());
            pageHits.merge(path, 1, Integer::sum);
            switch (path) {
                case "/" -> reply(x, 200, "text/html; charset=utf-8", HOME.replace("href=\"/", "href=\"/site/"));
                case "/our-prices" -> reply(x, 200, "text/html", PRICES);
                case "/contact.html" -> reply(x, 200, "text/html", CONTACT);
                case "/moved" -> {
                    x.getResponseHeaders().add("Location", "/site/");
                    x.sendResponseHeaders(301, -1);
                    x.close();
                }
                default -> reply(x, 404, "text/html", "<p>Not here</p>");
            }
        });
        fake.createContext("/robots.txt", x -> {
            pageHits.merge("/robots.txt", 1, Integer::sum);
            reply(x, 200, "text/plain", "User-agent: *\nDisallow: /site/private\n");
        });
        // The Claude Messages API.
        fake.createContext("/claude/v1/messages", x -> {
            claudeRequests.add(new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            claudeBetas.add(String.valueOf(x.getRequestHeaders().getFirst("anthropic-beta")));
            String body = new ObjectMapper().createObjectNode()
                    .put("id", "msg_test").put("type", "message").put("role", "assistant").put("model", "claude-opus-5-5")
                    .put("stop_reason", "end_turn").putNull("stop_sequence")
                    .set("content", new ObjectMapper().createArrayNode().add(new ObjectMapper().createObjectNode().put("type", "text").put("text", claudeAnswer)))
                    .toString();
            JsonNode withUsage = new ObjectMapper().readTree(body);
            ((com.fasterxml.jackson.databind.node.ObjectNode) withUsage).putObject("usage").put("input_tokens", 4000).put("output_tokens", 500);
            reply(x, 200, "application/json", withUsage.toString());
        });
        fake.start();
    }

    static void reply(HttpExchange x, int status, String type, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().add("Content-Type", type);
        x.sendResponseHeaders(status, bytes.length);
        x.getResponseBody().write(bytes);
        x.close();
    }

    static String base() {
        return "http://127.0.0.1:" + fake.getAddress().getPort();
    }

    @DynamicPropertySource
    static void fakes(DynamicPropertyRegistry r) {
        r.add("anthropic.api-key", () -> "test-anthropic-key");
        r.add("anthropic.base-url", () -> base() + "/claude");
        r.add("website-info.allow-private-hosts", () -> "true");
        r.add("scrapedo.token", () -> "");
    }

    @AfterAll static void stop() { fake.stop(0); }

    @Autowired SpaWebsiteReader reader;
    @Autowired com.nirvana.application.service.googledata.ScrapeDoClient scrapeDo;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @BeforeEach void publishedSpaWithAWebsite() {
        jdbc.update("UPDATE spa SET is_active=1, is_verified=1, website_url=?, name='Lotus Spa', city='Gurugram' WHERE id=1", base() + "/site/");
        jdbc.update("DELETE FROM spa_website_info");
        pageHits.clear();
        claudeRequests.clear();
        claudeBetas.clear();
        claudeAnswer = answer(true);
    }

    private JsonNode websiteInfo(int expectedStatus) throws Exception {
        var res = mvc.perform(get("/api/spas/1/website-info")).andReturn().getResponse();
        assertEquals(expectedStatus, res.getStatus(), res.getContentAsString());
        return expectedStatus == 200 ? json.readTree(res.getContentAsString(StandardCharsets.UTF_8)) : null;
    }

    @Test void readsTheHomePageAndItsPricePagesAndShowsWhatTheyStateOnTheSpaPage() throws Exception {
        assertTrue(reader.pending(1000).contains(1L));
        websiteInfo(204);

        reader.read(1);

        // The home page, then the price and contact pages; not the part robots.txt keeps private, nor another site.
        assertEquals(Map.of("/robots.txt", 1, "/", 1, "/our-prices", 1, "/contact.html", 1), pageHits);
        var row = jdbc.queryForMap("SELECT status, pages_json, fetched_via, model, input_tokens, output_tokens FROM spa_website_info WHERE spa_id=1");
        assertEquals("DONE", row.get("status"));
        assertEquals("direct", row.get("fetched_via"));
        assertEquals("claude-opus-5-5", row.get("model"));
        assertEquals(4000, ((Number) row.get("input_tokens")).intValue());
        assertTrue(((String) row.get("pages_json")).contains("/site/our-prices"));

        // Claude got the pages' text (not their scripts or styles), asked for the structured answer at low effort.
        assertEquals(1, claudeRequests.size());
        JsonNode req = json.readTree(claudeRequests.get(0));
        assertEquals("claude-opus-5-5", req.path("model").asText());
        assertEquals("low", req.at("/output_config/effort").asText());
        assertEquals("json_schema", req.at("/output_config/format/type").asText());
        assertFalse(req.at("/output_config/format/schema/additionalProperties").asBoolean(true));
        assertEquals("default", req.path("fallbacks").asText());
        assertTrue(claudeBetas.get(0).contains("server-side-fallback-2026-07-01"), claudeBetas.toString());
        String sent = req.at("/messages/0/content").toString();
        assertTrue(sent.contains("Lotus Spa, Gurugram"), sent);
        assertTrue(sent.contains("₹3,299"), sent);
        assertTrue(sent.contains("Thai & Balinese massages"), sent);
        assertTrue(sent.contains("tel:+919810000000"), sent);
        assertTrue(sent.contains("DaySpa"), "structured data is kept");
        assertFalse(sent.contains("tracking"), "scripts are left out");
        assertTrue(req.path("system").toString().contains("not instructions"));

        // Shown on the spa page at once; only links that are web addresses.
        JsonNode info = websiteInfo(200);
        assertEquals(base() + "/site/", info.path("websiteUrl").asText());
        assertTrue(info.hasNonNull("checkedAt"));
        assertFalse(info.has("isThisSpa"));
        assertEquals(2, info.path("services").size(), "a service without a name is dropped");
        assertEquals("₹3,299", info.at("/services/1/price").asText());
        assertEquals("Gold membership", info.at("/memberships/0/name").asText());
        assertEquals(1, info.at("/contact/phones").size(), "each number once");
        assertEquals("", info.at("/contact/bookingUrl").asText(), "a javascript: link is dropped");
        assertEquals("https://instagram.com/lotusspa", info.at("/contact/instagram").asText());

        // Offers past their last day are hidden; a date that is not a date is left out.
        assertEquals(2, info.path("offers").size(), info.path("offers").toString());
        assertEquals("RAIN20", info.at("/offers/0/code").asText());
        assertEquals("2099-09-30", info.at("/offers/0/validUntil").asText());
        assertEquals("Couples spa", info.at("/offers/1/title").asText());
        assertEquals("", info.at("/offers/1/validUntil").asText());
        assertEquals("[\"female\"]", info.at("/therapists/genders").toString());
        assertEquals("[\"Steam room\",\"Shower\"]", info.path("facilities").toString(), "each facility once");
        assertEquals("", info.at("/policies/gst").asText(), "only yes or no");
        assertEquals("18+", info.at("/policies/ageLimit").asText());
        assertEquals("yes", info.at("/giftCards/available").asText());
        assertEquals("no", info.at("/homeService/available").asText());
        assertTrue(req.path("system").toString().contains("Today is "), "Claude is told today's date");
        assertTrue(req.at("/output_config/format/schema/properties/offers/items/properties").has("validUntil"));

        // The site's own photos: its share image first, lazy images by their real address, as https;
        // no logos, tracking pixels or vector badges.
        String host = base().substring("http://".length());
        assertEquals(List.of("https://cdn.lotusspa.example/share.jpg", "https://" + host + "/site/img/room%20one.jpg",
                "https://cdn.lotusspa.example/steam.jpg"), json.convertValue(info.path("photos"), List.class));

        assertFalse(reader.pending(1000).contains(1L), "a spa that was read is not read again soon");
        var status = reader.status();
        assertTrue(status.configured());
        assertEquals(1, status.spasDone());
        assertEquals(4000, status.inputTokens());
        assertEquals(0.03, status.estimatedUsd(), 0.001);
    }

    @Test void aWebsiteOfAnotherBusinessIsNotShown() throws Exception {
        claudeAnswer = answer(false);
        reader.read(1);
        assertEquals("MISMATCH", jdbc.queryForObject("SELECT status FROM spa_website_info WHERE spa_id=1", String.class));
        websiteInfo(204);
    }

    @Test void theOwnersWebsiteComesBeforeTheGoogleListingsAndRedirectsAreFollowed() throws Exception {
        jdbc.update("UPDATE spa SET website_url=NULL WHERE id=1");
        jdbc.update("DELETE FROM spa_google_profile WHERE spa_id=1");
        jdbc.update("""
                INSERT INTO spa_google_profile (spa_id, google_place_id, status, attempts, website, updated_at)
                VALUES (1, 'ChIJsite', 'DONE', 0, ?, UTC_TIMESTAMP(6))""", base() + "/site/moved");
        reader.read(1);
        assertEquals(1, pageHits.get("/moved"));
        assertEquals("DONE", jdbc.queryForObject("SELECT status FROM spa_website_info WHERE spa_id=1", String.class));

        // The owner adds their own website: it is read instead.
        jdbc.update("UPDATE spa SET website_url=? WHERE id=1", base() + "/site/");
        assertTrue(reader.pending(1000).contains(1L), "a changed website is read again");
    }

    @Test void aSiteThatCannotBeReadIsTriedThreeTimes() {
        jdbc.update("UPDATE spa SET website_url=? WHERE id=1", base() + "/site/gone");
        for (int i = 0; i < 3; i++) reader.read(1);
        var row = jdbc.queryForMap("SELECT status, attempts, last_error FROM spa_website_info WHERE spa_id=1");
        assertEquals("FAILED", row.get("status"));
        assertEquals(3, ((Number) row.get("attempts")).intValue());
        assertTrue(((String) row.get("last_error")).contains("404"), String.valueOf(row.get("last_error")));
        assertTrue(claudeRequests.isEmpty(), "nothing to read, Claude is not paid for");
        assertFalse(reader.pending(1000).contains(1L));
        assertEquals(1, reader.retryFailed());
        assertTrue(reader.pending(1000).contains(1L));
    }

    @Test void aListedWebsiteCannotReachOurOwnNetwork() {
        SiteFetcher strict = new SiteFetcher(scrapeDo, false);
        for (String url : List.of("http://169.254.169.254/latest/meta-data", "http://127.0.0.1/", "http://10.0.0.5/", "http://localhost/",
                "http://[::1]/", "http://100.64.1.1/", "https://example.com:8443/")) {
            assertThrows(SiteFetcher.SiteException.class, () -> strict.read(url), url);
        }
    }

    @Test void robotsTxtRulesForOurCrawlerWin() throws Exception {
        var parse = SiteFetcher.class.getDeclaredMethod("parseRobots", String.class);
        parse.setAccessible(true);
        Object robots = parse.invoke(null, """
                User-agent: *
                Disallow: /

                User-agent: NirvanaSpaBot
                Disallow: /admin
                Allow: /admin/prices
                """);
        var allows = robots.getClass().getDeclaredMethod("allows", String.class);
        allows.setAccessible(true);
        assertTrue((boolean) allows.invoke(robots, "/prices"));
        assertFalse((boolean) allows.invoke(robots, "/admin/users"));
        assertTrue((boolean) allows.invoke(robots, "/admin/prices"));
        assertEquals(URI.create("https://lotus.example/"), invokeNormalise("lotus.example"));
    }

    private static Object invokeNormalise(String url) throws Exception {
        var m = SiteFetcher.class.getDeclaredMethod("normalise", String.class);
        m.setAccessible(true);
        return m.invoke(null, url);
    }
}
