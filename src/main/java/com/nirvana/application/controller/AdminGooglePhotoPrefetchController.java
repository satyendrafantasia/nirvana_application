package com.nirvana.application.controller;

import com.nirvana.application.service.googledata.GooglePhotoPrefetch;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

/**
 * The spa photo collection on the admin Google data screen: collects photo URLs through scrape.do
 * for the spas in the configured cities, and shows how many carousel requests were answered from
 * them instead of Google Places.
 */
@RestController
@RequestMapping("/api/admin/google-data/photos")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.admin()")
public class AdminGooglePhotoPrefetchController {

    private final GooglePhotoPrefetch prefetch;

    @GetMapping
    public GooglePhotoPrefetch.Status status() {
        return prefetch.status();
    }

    @PostMapping("/start")
    public GooglePhotoPrefetch.Status start() {
        try {
            prefetch.start();
        } catch (IllegalStateException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
        return prefetch.status();
    }

    @PostMapping("/pause")
    public GooglePhotoPrefetch.Status pause() {
        prefetch.pause();
        return prefetch.status();
    }

    @PostMapping("/retry-failed")
    public Map<String, Integer> retryFailed() {
        return Map.of("requeued", prefetch.retryFailed());
    }
}
