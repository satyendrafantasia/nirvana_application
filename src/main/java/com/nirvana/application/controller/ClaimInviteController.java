package com.nirvana.application.controller;

import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.security.UserPrincipal;
import com.nirvana.application.service.AuditTrailService;
import com.nirvana.application.service.ClaimInviteService;
import com.nirvana.application.service.ListingClaimService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

/** Owners of imported spas take them over from a private invite link; admins send and revoke. */
@RestController
@RequiredArgsConstructor
public class ClaimInviteController {
    private final ClaimInviteService invites;
    private final ListingClaimService claims;
    private final AuditTrailService audit;

    /** The landing page, before and after sign-in. The link is the credential, so it is never cached. */
    @GetMapping("/api/public/claim-invites/{token}")
    public ResponseEntity<ClaimInviteService.View> view(@PathVariable String token, HttpServletRequest http) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("Referrer-Policy", "no-referrer")
                .body(invites.view(token, currentUserOrNull(), http.getRemoteAddr()));
    }

    public record AcceptRequest(@NotBlank @Size(max = 200) String ownerName,
                                @AssertTrue(message = "Confirm that you are authorised to manage this spa") boolean authorised,
                                @NotBlank @Size(max = 32) String termsVersion) {}

    @PostMapping("/api/claim-invites/{token}/accept")
    public ClaimInviteService.Accepted accept(@PathVariable String token, @Valid @RequestBody AcceptRequest request, HttpServletRequest http) {
        try {
            return invites.accept(token, SecurityUtils.getCurrentUserId(), request.ownerName(), request.termsVersion(),
                    http.getRemoteAddr(), http.getHeader("User-Agent"));
        } catch (DataIntegrityViolationException e) {
            // Someone else's claim of this spa landed at the same moment.
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This spa is already on Nirvana or has a claim under review. If it is yours, contact partner support.");
        }
    }

    @GetMapping("/api/admin/claim-invites/config")
    @PreAuthorize("@staffAccess.admin()")
    public Map<String, Object> config() {
        return Map.of("enabled", invites.sendingEnabled());
    }

    public record SendRequest(@NotEmpty @Size(max = 50) List<Long> leadIds) {}

    @PostMapping("/api/admin/claim-invites")
    @PreAuthorize("@staffAccess.admin()")
    public List<ClaimInviteService.SendResult> send(@Valid @RequestBody SendRequest request) {
        return invites.send(request.leadIds(), SecurityUtils.getCurrentUserId());
    }

    public record RevokeRequest(@NotBlank @Size(max = 1000) String reason) {}

    /** Takes an imported spa away from the owner a claim gave it to and opens it for claiming again. */
    @PostMapping("/api/admin/listing-claims/{id}/revoke")
    @PreAuthorize("@staffAccess.admin()")
    public Map<String, String> revoke(@PathVariable long id, @Valid @RequestBody RevokeRequest request) {
        Long admin = SecurityUtils.getCurrentUserId();
        var revoked = claims.revokeOwner(id, admin, request.reason().strip());
        audit.record(AdminActionType.STATUS_CHANGE, "SPA_LISTING_CLAIM", id, admin,
                Map.of("status", "APPROVED", "spaId", revoked.get("spaId"), "ownerUserId", revoked.get("userId")),
                Map.of("status", "REVOKED", "spaId", revoked.get("spaId")), request.reason().strip());
        return Map.of("status", "REVOKED");
    }

    private static Long currentUserOrNull() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getPrincipal() instanceof UserPrincipal p ? p.getId() : null;
    }
}
