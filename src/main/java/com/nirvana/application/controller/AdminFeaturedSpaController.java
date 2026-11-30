package com.nirvana.application.controller;

import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.model.enums.KycStatus;
import com.nirvana.application.repository.SpaRepository;
import com.nirvana.application.repository.spec.SpaAddressSpecifications;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.AuditTrailService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin/featured-spas")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.admin()")
public class AdminFeaturedSpaController {
    private final SpaRepository spas;
    private final AuditTrailService audit;

    public record Selection(@NotBlank @Size(max = 100) String city, @NotNull Boolean featured) {}

    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void select(@PathVariable long id, @Valid @RequestBody Selection choice) {
        var spa = spas.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Spa not found"));
        String city = spa.getAddress() == null ? null : spa.getAddress().getCity();
        if (city == null || !SpaAddressSpecifications.cityNames(city).equals(SpaAddressSpecifications.cityNames(choice.city())))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The spa's city has changed. Refresh the list.");
        if (choice.featured() && !(Boolean.TRUE.equals(spa.getIsActive()) && Boolean.TRUE.equals(spa.getIsVerified())
                && spa.getKycStatus() == KycStatus.APPROVED))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Only live, approved spas can be featured.");
        boolean before = Boolean.TRUE.equals(spa.getIsFeatured());
        if (before == choice.featured()) return;
        spa.setIsFeatured(choice.featured());
        audit.record(AdminActionType.UPDATE, "SPA", id, SecurityUtils.getCurrentUserId(),
                java.util.Map.of("featured", before), java.util.Map.of("featured", choice.featured()), "City featured listing");
    }
}
