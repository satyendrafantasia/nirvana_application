package com.nirvana.application.controller;

import com.nirvana.application.service.googledata.GoogleDataJob;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

/**
 * The Google data collector: listed spas' details and reviews, then new spa leads by city,
 * through scrape.do. Admins switch it on and off and watch its progress here.
 */
@RestController
@RequestMapping("/api/admin/google-data")
@RequiredArgsConstructor
@Validated
@PreAuthorize("@staffAccess.admin()")
public class AdminGoogleDataController {

    private final GoogleDataJob job;

    @GetMapping
    public GoogleDataJob.Status status() {
        return job.status(true);
    }

    /** @param autoOnboard list each new spa found straight away (bookable, starter menu) */
    public record StartRequest(@Min(0) @Max(10_000_000) Integer creditFloor, Boolean autoOnboard) {}

    @PostMapping("/start")
    public GoogleDataJob.Status start(@RequestBody(required = false) StartRequest body) {
        try {
            job.start(body == null ? null : body.creditFloor(), body == null ? null : body.autoOnboard());
        } catch (IllegalStateException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
        return job.status(false);
    }

    @PostMapping("/pause")
    public GoogleDataJob.Status pause() {
        job.pause();
        return job.status(false);
    }

    @PostMapping("/retry-failed")
    public Map<String, Integer> retryFailed() {
        return Map.of("requeued", job.retryFailed());
    }
}
