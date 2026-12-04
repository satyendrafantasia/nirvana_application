package com.nirvana.application.controller;

import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.StaffWebPush;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Browser notifications for a spa's owner and front-desk staff. Each browser is identified by its
 * push endpoint, which the page reads from its own service worker registration.
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/owner/web-push/spas/{spa}")
@PreAuthorize("isAuthenticated()")
public class StaffWebPushController {
    private final StaffWebPush push;

    public record Device(@Size(max = 1024) String endpoint) {}
    public record Keys(@NotBlank @Size(max = 128) String p256dh, @NotBlank @Size(max = 64) String auth) {}
    /** The shape of the browser's PushSubscription.toJSON(). */
    public record Subscription(@NotBlank @Size(max = 1024) String endpoint, @NotNull @Valid Keys keys) {}
    public record Known(@NotBlank @Size(max = 1024) String endpoint) {}

    @PostMapping("/status")
    public Map<String, Object> status(@PathVariable long spa, @Valid @RequestBody(required = false) Device device) {
        return push.status(spa, SecurityUtils.getCurrentUserId(), device == null ? null : device.endpoint());
    }

    @PutMapping("/subscription")
    public void subscribe(@PathVariable long spa, @Valid @RequestBody Subscription s,
                          @RequestHeader(value = "User-Agent", required = false) String userAgent) {
        push.subscribe(spa, SecurityUtils.getCurrentUserId(),
                new StaffWebPush.Subscription(s.endpoint(), s.keys().p256dh(), s.keys().auth()), userAgent);
    }

    @PostMapping("/unsubscribe")
    public void unsubscribe(@PathVariable long spa, @Valid @RequestBody Known device) {
        push.unsubscribe(spa, SecurityUtils.getCurrentUserId(), device.endpoint());
    }

    @PostMapping("/test")
    public void test(@PathVariable long spa, @Valid @RequestBody Known device) {
        push.sendTest(spa, SecurityUtils.getCurrentUserId(), device.endpoint());
    }
}
