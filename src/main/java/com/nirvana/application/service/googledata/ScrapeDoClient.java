package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

/**
 * scrape.do's Google Maps API: search, place and reviews. Each successful call costs 10 credits;
 * failed ones cost nothing. The token comes from SCRAPEDO_TOKEN and never leaves this class.
 */
@Slf4j
@Component
public class ScrapeDoClient {

    private static final String BASE = "https://api.scrape.do/plugin/google/maps/";

    private final String token;
    private final String base;
    private final String infoUrl;
    private final String renderUrl;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
    /** Credits left, as the last response said. */
    private final AtomicReference<Integer> remaining = new AtomicReference<>();

    public ScrapeDoClient(@Value("${scrapedo.token:}") String token,
                          @Value("${scrapedo.base-url:" + BASE + "}") String base,
                          @Value("${scrapedo.info-url:https://api.scrape.do/info}") String infoUrl,
                          @Value("${scrapedo.render-url:https://api.scrape.do/}") String renderUrl,
                          ObjectMapper json) {
        this.token = token == null ? "" : token.strip();
        this.base = base.endsWith("/") ? base : base + "/";
        this.infoUrl = infoUrl;
        this.renderUrl = renderUrl;
        this.json = json;
    }

    /** A call that did not give a usable answer. {@code notFound} means Google has no such listing. */
    public static class ScrapeDoException extends RuntimeException {
        private final boolean notFound;
        private final boolean outOfCredits;
        public ScrapeDoException(String message, boolean notFound, boolean outOfCredits) {
            super(message);
            this.notFound = notFound;
            this.outOfCredits = outOfCredits;
        }
        public boolean notFound() { return notFound; }
        public boolean outOfCredits() { return outOfCredits; }
    }

    public boolean configured() {
        return !token.isEmpty();
    }

    public Integer remainingCredits() {
        return remaining.get();
    }

    /** Asks scrape.do how many credits are left this month (free). */
    public Integer fetchRemainingCredits() {
        if (!configured()) return null;
        try {
            HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(infoUrl + "?token=" + enc(token)))
                    .timeout(Duration.ofSeconds(20)).GET().build(), HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) return remaining.get();
            JsonNode info = json.readTree(res.body());
            if (info.path("RemainingMonthlyRequest").canConvertToInt()) remaining.set(info.path("RemainingMonthlyRequest").asInt());
        } catch (IOException e) {
            log.warn("scrape.do info failed: {}", e.getClass().getSimpleName());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return remaining.get();
    }

    /** One page (up to 20 results) of a Maps search around a point. {@code start} is 0, 20, 40... */
    public JsonNode search(String query, double lat, double lng, int zoom, int start) {
        Map<String, String> p = new LinkedHashMap<>();
        p.put("q", query);
        p.put("ll", String.format(java.util.Locale.ROOT, "@%.6f,%.6f,%dz", lat, lng, zoom));
        if (start > 0) p.put("start", String.valueOf(start));
        p.put("gl", "in");
        p.put("hl", "en");
        return get("search", p);
    }

    /** A Google Maps search with no map position: Google picks the place the words name. */
    public JsonNode search(String query) {
        Map<String, String> p = new LinkedHashMap<>();
        p.put("q", query);
        p.put("gl", "in");
        p.put("hl", "en");
        return get("search", p);
    }

    /** A listing's details by Place ID. */
    public JsonNode place(String placeId) {
        Map<String, String> p = new LinkedHashMap<>();
        p.put("place_id", placeId);
        p.put("gl", "in");
        p.put("hl", "en");
        return get("place", p);
    }

    /** One page of a listing's reviews, newest first; pass the previous page's token for the next. */
    public JsonNode reviews(String dataId, String placeId, String nextPageToken) {
        Map<String, String> p = new LinkedHashMap<>();
        if (dataId != null && !dataId.isBlank()) p.put("data_id", dataId);
        else p.put("place_id", placeId);
        p.put("num", Integer.toString(SpaGoogleEnricher.REVIEWS_KEPT));
        p.put("sort_by", "newest");
        if (nextPageToken != null && !nextPageToken.isBlank()) p.put("next_page_token", nextPageToken);
        p.put("gl", "in");
        p.put("hl", "en");
        return get("reviews", p);
    }

    /** Clicks a listing's main photo, which opens its full photo gallery ("See photos"). */
    private static final String OPEN_GALLERY = "var b=document.querySelector(\"button[jsaction*='heroHeaderImage']\")"
            + "||document.querySelector(\"button[aria-label^='Photo of']\")"
            + "||Array.from(document.querySelectorAll('button')).find(function(x){return /^(See photos|All photos|Photos)/i"
            + ".test(x.getAttribute('aria-label')||x.innerText||'')});if(b)b.click();";
    /** Scrolls every scrollable pane to its end, so the gallery loads its next photos. */
    private static final String SCROLL_GALLERY = "document.querySelectorAll('div').forEach(function(e){"
            + "if(e.scrollHeight>e.clientHeight+50){e.scrollTop=e.scrollHeight}});";
    private static final int GALLERY_SCROLLS = 5;

    /**
     * A listing's photo gallery as Google Maps shows it after "See photos", as rendered HTML: the
     * listing is opened in scrape.do's browser (residential proxy in India), its main photo clicked
     * and the gallery scrolled a few times. The plugin's place call only has one photo per category;
     * this has the gallery. Costs about 25 credits. Depends on Google's page, so it can stop finding
     * photos when Google changes it.
     */
    public String galleryPage(String placeId) {
        StringBuilder actions = new StringBuilder("[{\"Action\":\"WaitSelector\",\"WaitSelector\":\"h1\",\"Timeout\":15000},")
                .append("{\"Action\":\"Execute\",\"Execute\":").append(jsonString(OPEN_GALLERY)).append("},")
                .append("{\"Action\":\"Wait\",\"Timeout\":3000}");
        for (int i = 0; i < GALLERY_SCROLLS; i++) {
            actions.append(",{\"Action\":\"Execute\",\"Execute\":").append(jsonString(SCROLL_GALLERY)).append("}")
                    .append(",{\"Action\":\"Wait\",\"Timeout\":1500}");
        }
        actions.append(']');
        Map<String, String> p = new LinkedHashMap<>();
        p.put("url", "https://www.google.com/maps/place/?q=place_id:" + placeId + "&hl=en&gl=in");
        p.put("render", "true");
        p.put("super", "true");
        p.put("geoCode", "in");
        p.put("timeout", "90000");
        p.put("playWithBrowser", actions.toString());
        return send(renderUrl, p, Duration.ofSeconds(150));
    }

    private String jsonString(String s) {
        try {
            return json.writeValueAsString(s);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private JsonNode get(String path, Map<String, String> params) {
        String body = send(base + path, params, Duration.ofSeconds(90));
        try {
            return json.readTree(body);
        } catch (IOException e) {
            throw new ScrapeDoException("Unreadable answer: " + e.getClass().getSimpleName(), false, false);
        }
    }

    private String send(String endpoint, Map<String, String> params, Duration timeout) {
        if (!configured()) throw new ScrapeDoException("SCRAPEDO_TOKEN is not set.", false, false);
        StringBuilder url = new StringBuilder(endpoint).append("?token=").append(enc(token));
        params.forEach((k, v) -> url.append('&').append(k).append('=').append(enc(v)));
        String last = "no answer";
        // scrape.do documents transient 502s as worth one retry.
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(url.toString()))
                        .timeout(timeout).GET().build(), HttpResponse.BodyHandlers.ofString());
                res.headers().firstValue("scrape.do-remaining-credits").ifPresent(v -> {
                    try { remaining.set(Integer.parseInt(v.strip())); } catch (NumberFormatException ignored) { }
                });
                int code = res.statusCode();
                if (code == 200) return res.body();
                String message = message(res.body());
                if (code == 401 || code == 403 || code == 429 && message.toLowerCase().contains("credit")) {
                    throw new ScrapeDoException("scrape.do refused the request (" + code + "): " + message, false, true);
                }
                if (code == 404 || (code == 400 && message.toLowerCase().contains("not found"))) {
                    throw new ScrapeDoException("Not found: " + message, true, false);
                }
                last = code + " " + message;
                if (code < 500 && code != 429) break;
            } catch (IOException e) {
                last = e.getClass().getSimpleName();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new ScrapeDoException("Interrupted", false, false);
            }
            try { Thread.sleep(3000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); break; }
        }
        throw new ScrapeDoException(last.length() > 300 ? last.substring(0, 300) : last, false, false);
    }

    private String message(String body) {
        try {
            JsonNode n = json.readTree(body);
            String m = n.path("message").asText(n.path("error").asText(""));
            if (!m.isBlank()) return m;
        } catch (IOException ignored) { }
        return body == null ? "" : body.length() > 200 ? body.substring(0, 200) : body;
    }

    private static String enc(String v) {
        return URLEncoder.encode(v, StandardCharsets.UTF_8);
    }
}
