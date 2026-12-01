package com.nirvana.application.controller;

import com.nirvana.application.service.SpaPaymentModes;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import java.util.Map;

@RestController
@RequiredArgsConstructor
public class CheckoutOptionsController {
    private final SpaPaymentModes modes;

    /** Which ways to pay checkout may offer: at one spa when {@code spaId} is given, otherwise platform-wide. */
    @GetMapping("/api/bookings/payment-options")
    public Map<String, Object> paymentOptions(@RequestParam(required = false) Long spaId) {
        SpaPaymentModes.Options o = spaId == null ? modes.platformDefault() : modes.options(spaId);
        return Map.of("online", o.online(), "offline", o.offline(), "mode", o.mode().name());
    }
}
