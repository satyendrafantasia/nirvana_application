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
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
    /** Credits left, as the last response said. */
    private final AtomicReference<Integer> remaining = new AtomicReference<>();

    public ScrapeDoClient(@Value("${scrapedo.token:}") String token,
                          @Value("${scrapedo.base-url:" + BASE + "}") String base,
                          @Value("${scrapedo.info-url:https://api.scrape.do/info}") String infoUrl,
                          ObjectMapper json) {
        this.token = token == null ? "" : token.strip();
        this.base = base.endsWith("/") ? base : base + "/";
        this.infoUrl = infoUrl;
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

    /** Up to 20 of a listing's reviews, newest first; pass the previous page's token for the next. */
    public JsonNode reviews(String dataId, String placeId, String nextPageToken) {
        Map<String, String> p = new LinkedHashMap<>();
        if (dataId != null && !dataId.isBlank()) p.put("data_id", dataId);
        else p.put("place_id", placeId);
        p.put("num", "20");
        p.put("sort_by", "newest");
        if (nextPageToken != null && !nextPageToken.isBlank()) p.put("next_page_token", nextPageToken);
        p.put("gl", "in");
        p.put("hl", "en");
        return get("reviews", p);
    }

    private JsonNode get(String path, Map<String, String> params) {
        if (!configured()) throw new ScrapeDoException("SCRAPEDO_TOKEN is not set.", false, false);
        StringBuilder url = new StringBuilder(base).append(path).append("?token=").append(enc(token));
        params.forEach((k, v) -> url.append('&').append(k).append('=').append(enc(v)));
        String last = "no answer";
        // scrape.do documents transient 502s as worth one retry.
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(url.toString()))
                        .timeout(Duration.ofSeconds(90)).GET().build(), HttpResponse.BodyHandlers.ofString());
                res.headers().firstValue("scrape.do-remaining-credits").ifPresent(v -> {
                    try { remaining.set(Integer.parseInt(v.strip())); } catch (NumberFormatException ignored) { }
                });
                int code = res.statusCode();
                if (code == 200) return json.readTree(res.body());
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
