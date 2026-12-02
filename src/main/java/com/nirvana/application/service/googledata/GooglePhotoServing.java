package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.nirvana.application.service.CityPlacesClient;
import com.nirvana.application.service.impl.SpaReadService;
import com.nirvana.application.service.googledata.GooglePhotoMetrics.Kind;
import com.nirvana.application.service.googledata.GooglePhotoMetrics.Source;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;

/**
 * Decides where a spa's carousel photos come from: the photo URLs stored in our tables (collected
 * through scrape.do) whenever there are any, otherwise the Google Places call, unchanged. What Google
 * Places returns is passed on, never stored.
 */
@Service
public class GooglePhotoServing {

    private final StoredGoogleListing stored;
    private final CityPlacesClient places;
    private final GooglePhotoMetrics metrics;
    private final SpaReadService spas;

    public GooglePhotoServing(StoredGoogleListing stored, CityPlacesClient places, GooglePhotoMetrics metrics, SpaReadService spas) {
        this.stored = stored;
        this.places = places;
        this.metrics = metrics;
        this.spas = spas;
    }

    /** The photo list, and whether it came from storage (cacheable) or Google (not). */
    public record Photos(JsonNode body, boolean stored) {}

    public Photos photos(long spaId, String placeId, boolean includeReviews) {
        if (!includeReviews) {
            var spa = spas.getPublicSpaDetails(spaId);
            var collected = stored.photos(spaId, placeId, spa.images(), spa.heroImageUrl());
            if (collected != null) {
                metrics.served(Kind.LIST, Source.STORED);
                return new Photos(collected, true);
            }
        }
        Photos out = new Photos(places.photos(placeId, includeReviews), false);
        metrics.served(Kind.LIST, Source.GOOGLE);
        return out;
    }

    public ResponseEntity<byte[]> image(long spaId, String placeId, String photoId) {
        if (photoId.startsWith(StoredGoogleListing.PHOTO_PREFIX)) {
            ResponseEntity<byte[]> image = stored.image(spaId, photoId);
            metrics.served(Kind.IMAGE, Source.STORED);
            return image;
        }
        ResponseEntity<byte[]> image = places.photoImage(placeId, photoId);
        metrics.served(Kind.IMAGE, Source.GOOGLE);
        return image;
    }
}
