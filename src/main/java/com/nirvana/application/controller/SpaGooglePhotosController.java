package com.nirvana.application.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.nirvana.application.service.CityPlacesClient;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Live Google Maps photos and optional reviews for a published spa.
 * The Place ID comes from the spa record for both signed-in visitors and guests.
 */
@RestController
@RequestMapping("/api/spas/{spaId}")
@RequiredArgsConstructor
public class SpaGooglePhotosController {
    private final CityPlacesClient places;
    private final JdbcTemplate jdbc;

    @GetMapping("/google-photos")
    public ResponseEntity<JsonNode> photos(@PathVariable long spaId,
                                           @RequestParam(defaultValue = "false") boolean includeReviews) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(places.photos(placeId(spaId), includeReviews));
    }

    @GetMapping("/google-reviews")
    public ResponseEntity<JsonNode> reviews(@PathVariable long spaId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(places.reviews(placeId(spaId)));
    }

    /** One photo from the list above, as an image. */
    @GetMapping("/google-photos/{photoId}/image")
    public ResponseEntity<byte[]> image(@PathVariable long spaId, @PathVariable String photoId) {
        return places.photoImage(placeId(spaId), photoId);
    }

    private String placeId(long spaId) {
        var ids = jdbc.queryForList("SELECT google_place_id FROM spa WHERE id=? AND is_active=1 AND is_verified=1 AND google_place_id IS NOT NULL",
                String.class, spaId);
        if (ids.isEmpty() || ids.get(0).isBlank()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No linked Google listing for this spa.");
        return ids.get(0);
    }
}
