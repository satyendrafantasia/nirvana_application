package com.nirvana.application.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;

@RestController
public class AdminDeploymentController {
    public enum Outcome { SUCCEEDED, ROLLED_BACK, FAILED }
    public record Deployment(Outcome outcome, String commit, String ciAttempt, Instant at) {}
    public record Status(String liveCommit, Instant deployedAt, Deployment lastDeployment,
                         String pendingCommit, Instant observedAt) {}

    private final ObjectMapper mapper;
    private final Path file;

    public AdminDeploymentController(ObjectMapper mapper,
            @Value("${app.deployment.status-file:/run/nirvana/deployment-status/status.json}") String file) {
        this.mapper = mapper;
        this.file = Path.of(file);
    }

    @GetMapping("/api/admin/deployment-status")
    @PreAuthorize("@staffAccess.admin()")
    public ResponseEntity<Status> status() {
        try (var input = Files.newInputStream(file)) {
            Status data = mapper.readValue(input, Status.class);
            if (data == null || data.liveCommit() == null || !data.liveCommit().matches("[0-9a-f]{40}")
                    || data.deployedAt() == null || data.observedAt() == null) {
                throw new IOException("Incomplete deployment snapshot");
            }
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(data);
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Deployment status is unavailable.");
        }
    }
}
