package com.nirvana.application.controller;

import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.AdminBookingService;
import com.nirvana.application.service.AdminBookingService.BookingPage;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * Every booking on the platform, for admins. Changing one goes through the spa's own front-desk
 * endpoints (/api/owner/spas/{spa}/bookings/... and /desk/bookings/...), which admins may use on any
 * spa; refunds an admin starts are here.
 */
@RestController
@RequestMapping("/api/admin/bookings")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.ops()")
public class AdminBookingController {

    private final AdminBookingService service;

    @GetMapping
    public BookingPage search(@RequestParam(required = false) String q,
                              @RequestParam(required = false) Long spaId,
                              @RequestParam(required = false) String status,
                              @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                              @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
                              @RequestParam(defaultValue = "0") int page,
                              @RequestParam(defaultValue = "25") int size) {
        return service.search(q, spaId, status, from, to, page, size);
    }

    @GetMapping("/spas")
    public List<Map<String, Object>> spas(@RequestParam(required = false) String q) {
        return service.spas(q);
    }

    @GetMapping("/{id}")
    public Map<String, Object> detail(@PathVariable Long id) {
        return service.detail(id);
    }

    public record RefundRequest(@Positive Integer amountCents, @NotBlank @Size(max = 500) String reason, boolean voucher) {}

    /** Refunds the booking's online payment (all of what's left, or {@code amountCents}), or issues a voucher. */
    @PostMapping("/{id}/refund")
    @PreAuthorize("@staffAccess.finance()")
    public Map<String, Object> refund(@PathVariable Long id, @Valid @RequestBody RefundRequest request) {
        return service.refund(id, SecurityUtils.getCurrentUserId(), request.amountCents(), request.reason(), request.voucher());
    }
}
