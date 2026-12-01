package com.nirvana.application.controller;

import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.impl.TherapistSwap;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** The front desk gives an appointment to another therapist at the same time. */
@RestController
@RequestMapping("/api/owner/spas/{spa}/desk/bookings/{id}/therapist")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.desk(#spa)")
public class DeskTherapistController {

    private final TherapistSwap swaps;

    /** differentTypeAgreed: the guest asked for a therapist type and agreed to someone of another type. */
    public record SwapInput(@NotNull @Positive Long therapistId, @Size(max = 300) String reason, boolean differentTypeAgreed) {}

    @GetMapping("/candidates")
    public List<TherapistSwap.Candidate> candidates(@PathVariable long spa, @PathVariable long id) {
        return swaps.candidates(spa, id);
    }

    @PostMapping
    public TherapistSwap.Swapped swap(@PathVariable long spa, @PathVariable long id, @Valid @RequestBody SwapInput input) {
        return swaps.swap(spa, id, input.therapistId(), input.reason(), input.differentTypeAgreed(), SecurityUtils.getCurrentUserId());
    }
}
