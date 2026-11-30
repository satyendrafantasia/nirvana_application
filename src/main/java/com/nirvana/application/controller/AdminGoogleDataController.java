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

import com.nirvana.application.service.googledata.LeadHarvester;
import com.nirvana.application.service.googledata.ScrapeDoClient;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;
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

    /** Every city on the list and every place imported, with how far each has got. */
    @GetMapping("/cities")
    public List<LeadHarvester.CityProgress> cities() {
        return job.cities();
    }

    /**
     * Import one city or place: {@code city} is a city on the list (or another name for it) or any
     * place, like "Sector 29, Gurugram". {@code radiusKm}: how far out to search; {@code areaKm}: the
     * size of each area searched (2, 3 or 4 km); {@code details}: collect the spas' Google details and
     * reviews there afterwards; {@code again}: search a city already done once more.
     */
    public record ImportRequest(@NotBlank @Size(max = 100) String city, Double radiusKm, Double areaKm, Boolean details, Boolean again,
                                @Min(0) @Max(10_000_000) Integer creditFloor, Boolean autoOnboard, @Min(0) Integer expectedPages) {}

    @PostMapping("/preview")
    public LeadHarvester.Preview preview(@RequestBody @Valid ImportRequest body) {
        try {
            return job.preview(body.city(), body.radiusKm(), body.areaKm(), Boolean.TRUE.equals(body.again()));
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        }
    }

    @PostMapping("/import")
    public LeadHarvester.Imported importCity(@RequestBody @Valid ImportRequest body) {
        try {
            return job.importCity(body.city(), body.radiusKm(), body.areaKm(), !Boolean.FALSE.equals(body.details()),
                    Boolean.TRUE.equals(body.again()), body.creditFloor(), body.autoOnboard(), body.expectedPages());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IllegalStateException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        } catch (ScrapeDoClient.ScrapeDoException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "The Google Maps search failed: " + e.getMessage());
        }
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
