package com.nirvana.application.controller;

import com.nirvana.application.service.website.SpaWebsiteReader;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

/** The spa website reader on the admin Google data screen. */
@RestController
@RequestMapping("/api/admin/google-data/websites")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.admin()")
public class AdminSpaWebsiteController {

    private final SpaWebsiteReader reader;

    @GetMapping
    public SpaWebsiteReader.Status status() {
        return reader.status();
    }

    @PostMapping("/start")
    public SpaWebsiteReader.Status start() {
        try {
            reader.start();
        } catch (IllegalStateException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
        return reader.status();
    }

    @PostMapping("/pause")
    public SpaWebsiteReader.Status pause() {
        reader.pause();
        return reader.status();
    }

    @PostMapping("/retry-failed")
    public Map<String, Integer> retryFailed() {
        return Map.of("requeued", reader.retryFailed());
    }
}
