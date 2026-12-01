package com.nirvana.application.controller;

import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.SpaPaymentModes;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/** The owner chooses how customers pay: online only, at the spa only, or either. */
@RestController
@RequestMapping("/api/owner/spas/{spa}/payment-modes")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.spa(#spa)")
public class OwnerPaymentModeController {

    private final SpaPaymentModes modes;

    public record ModeInput(@NotNull SpaPaymentModes.Mode mode) {}

    @GetMapping
    public SpaPaymentModes.Options get(@PathVariable long spa) {
        return modes.options(spa);
    }

    @PutMapping
    public SpaPaymentModes.Options set(@PathVariable long spa, @Valid @RequestBody ModeInput input) {
        return modes.set(spa, input.mode(), SecurityUtils.getCurrentUserId());
    }
}
