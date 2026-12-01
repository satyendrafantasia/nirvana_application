package com.nirvana.application.service;

import com.nirvana.application.config.RazorpayProperties;
import com.nirvana.application.model.enums.AdminActionType;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

/**
 * How a spa takes payment for the bookings customers make themselves: online only, at the spa only, or both.
 * Bookings the spa makes (front desk, accepted requests) and package sessions are not limited by it.
 */
@Service
@RequiredArgsConstructor
public class SpaPaymentModes {

    public enum Mode {
        ONLINE, AT_SPA, BOTH;

        public boolean online() { return this != AT_SPA; }
        public boolean atSpa() { return this != ONLINE; }
    }

    /** What checkout may offer at one spa now. Online also needs the platform's Razorpay to be ready. */
    public record Options(boolean online, boolean offline, Mode mode) {}

    private final JdbcTemplate db;
    private final RazorpayProperties razorpay;
    private final AuditTrailService audit;

    public Mode of(long spaId) {
        List<String> found = db.queryForList("SELECT payment_modes FROM spa WHERE id=?", String.class, spaId);
        if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Spa not found.");
        return parse(found.get(0));
    }

    public Options options(long spaId) {
        Mode mode = of(spaId);
        return new Options(mode.online() && razorpay.readyForCheckout(), mode.atSpa(), mode);
    }

    /** The platform-wide answer when no spa is named: whatever the gateway allows, and paying at the spa. */
    public Options platformDefault() {
        return new Options(razorpay.readyForCheckout(), true, Mode.BOTH);
    }

    public void requireOnline(long spaId) {
        if (!of(spaId).online())
            throw new IllegalStateException("This spa takes payment at the spa only. Choose pay at spa to book.");
    }

    public void requireAtSpa(long spaId) {
        if (!of(spaId).atSpa())
            throw new IllegalStateException("This spa takes online payment only. Pay online to confirm your booking.");
    }

    @Transactional
    public Options set(long spaId, Mode mode, Long actorId) {
        Mode before = of(spaId);
        if (mode.online() && !mode.atSpa() && !razorpay.readyForCheckout())
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Online payment isn't switched on for Nirvana yet, so customers couldn't book. Choose 'Both' or 'At the spa'.");
        if (before != mode) {
            db.update("UPDATE spa SET payment_modes=? WHERE id=?", mode.name(), spaId);
            audit.record(AdminActionType.UPDATE, "SPA", spaId, actorId, Map.of("paymentModes", before.name()),
                    Map.of("action", "PAYMENT_MODES_CHANGED", "paymentModes", mode.name()), null);
        }
        return options(spaId);
    }

    static Mode parse(String value) {
        try {
            return value == null ? Mode.BOTH : Mode.valueOf(value);
        } catch (IllegalArgumentException unknown) {
            return Mode.BOTH;
        }
    }
}
