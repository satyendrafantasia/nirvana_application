package com.nirvana.application.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nirvana.application.service.website.SpaWebsiteReader;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.concurrent.TimeUnit;

/** What a spa's own website says (services and prices, plans, contact details), for the spa page. */
@RestController
@RequiredArgsConstructor
public class SpaWebsiteInfoController {

    private final SpaWebsiteReader reader;
    private final ObjectMapper json;

    /** 204 when nothing has been read from the spa's website. */
    @GetMapping("/api/spas/{spaId}/website-info")
    public ResponseEntity<JsonNode> websiteInfo(@PathVariable long spaId) throws IOException {
        var row = reader.published(spaId);
        if (row.isEmpty()) return ResponseEntity.noContent().cacheControl(CacheControl.maxAge(10, TimeUnit.MINUTES)).build();
        ObjectNode out = (ObjectNode) json.readTree((String) row.get().get("info_json"));
        out.remove("isThisSpa");
        // An offer past its last day is not shown, though the website may still list it.
        String today = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).toString();
        if (out.get("offers") instanceof com.fasterxml.jackson.databind.node.ArrayNode offers) {
            for (int i = offers.size() - 1; i >= 0; i--) {
                String until = offers.get(i).path("validUntil").asText("");
                if (!until.isEmpty() && until.compareTo(today) < 0) offers.remove(i);
            }
        }
        out.put("websiteUrl", (String) row.get().get("website_url"));
        Object fetched = row.get().get("fetched_at");
        LocalDateTime at = fetched instanceof java.sql.Timestamp t ? t.toLocalDateTime() : fetched instanceof LocalDateTime l ? l : null;
        if (at != null) out.put("checkedAt", at.atOffset(ZoneOffset.UTC).toInstant().toString());
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(1, TimeUnit.HOURS).cachePublic()).body(out);
    }
}
