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
 * Google Maps photos and reviews for a published spa: the ones collected into our own tables
 * when there are any (see the Google data collector), otherwise live from Google Places.
 * The Place ID comes from the spa record for both signed-in visitors and guests.
 */
@RestController
@RequestMapping("/api/spas/{spaId}")
@RequiredArgsConstructor
public class SpaGooglePhotosController {
    private final CityPlacesClient places;
    private final JdbcTemplate jdbc;
    private final com.nirvana.application.service.googledata.StoredGoogleListing stored;

    @GetMapping("/google-photos")
    public ResponseEntity<JsonNode> photos(@PathVariable long spaId,
                                           @RequestParam(defaultValue = "false") boolean includeReviews) {
        String placeId = placeId(spaId);
        // Collected photos first; Google is asked only for a spa we have none for.
        var collected = includeReviews ? null : stored.photos(spaId, placeId);
        if (collected != null) return ResponseEntity.ok().cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1))).body(collected);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(places.photos(placeId, includeReviews));
    }

    @GetMapping("/google-reviews")
    public ResponseEntity<JsonNode> reviews(@PathVariable long spaId) {
        String placeId = placeId(spaId);
        // Reviews collected into our own table; Google is asked only for a spa we have none for.
        var collected = stored.reviews(spaId, placeId);
        if (collected != null) return ResponseEntity.ok().cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1))).body(collected);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(places.reviews(placeId));
    }

    /** One photo from the list above, as an image. */
    @GetMapping("/google-photos/{photoId}/image")
    public ResponseEntity<byte[]> image(@PathVariable long spaId, @PathVariable String photoId) {
        String placeId = placeId(spaId);
        if (photoId.startsWith(com.nirvana.application.service.googledata.StoredGoogleListing.PHOTO_PREFIX)) return stored.image(spaId, photoId);
        return places.photoImage(placeId, photoId);
    }

    private String placeId(long spaId) {
        var ids = jdbc.queryForList("SELECT google_place_id FROM spa WHERE id=? AND is_active=1 AND is_verified=1 AND google_place_id IS NOT NULL",
                String.class, spaId);
        if (ids.isEmpty() || ids.get(0).isBlank()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No linked Google listing for this spa.");
        return ids.get(0);
    }
}
