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
    private final com.nirvana.application.service.googledata.GooglePhotoServing photoServing;

    @GetMapping("/google-photos")
    public ResponseEntity<JsonNode> photos(@PathVariable long spaId,
                                           @RequestParam(defaultValue = "false") boolean includeReviews) {
        String placeId = placeId(spaId);
        // Stored photos first; Google Places is called, as before, only for a spa with none stored.
        var photos = photoServing.photos(spaId, placeId, includeReviews);
        return ResponseEntity.ok().cacheControl(photos.stored() ? CacheControl.maxAge(java.time.Duration.ofHours(1)) : CacheControl.noStore())
                .body(photos.body());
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
        return photoServing.image(spaId, placeId, photoId);
    }

    private String placeId(long spaId) {
        var ids = jdbc.queryForList("SELECT google_place_id FROM spa WHERE id=? AND is_active=1 AND is_verified=1 AND google_place_id IS NOT NULL",
                String.class, spaId);
        if (ids.isEmpty() || ids.get(0).isBlank()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No linked Google listing for this spa.");
        return ids.get(0);
    }
}
