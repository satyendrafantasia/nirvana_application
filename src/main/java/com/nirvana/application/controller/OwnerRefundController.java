package com.nirvana.application.controller;

import com.nirvana.application.model.dto.RefundResponseDto;
import com.nirvana.application.model.enums.PaymentStatus;
import com.nirvana.application.model.enums.RefundRequestStatus;
import com.nirvana.application.repository.PaymentRefundRepository;
import com.nirvana.application.repository.PaymentRepository;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.RefundManagementService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

/**
 * The spa owner returns money a customer paid online for one of the spa's bookings: all that's left, or part of it,
 * with a reason. It goes through the same refund path as Nirvana's finance team (gateway refund, audit log), and
 * the amount is taken off the spa's next payout. Front-desk staff can't do this.
 */
@RestController
@RequestMapping("/api/owner/spas/{spa}/bookings/{booking}/refund")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.spa(#spa)")
public class OwnerRefundController {

    private static final List<PaymentStatus> PAID = List.of(PaymentStatus.CAPTURED, PaymentStatus.COMPLETED,
            PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED);
    private static final List<RefundRequestStatus> OPEN = List.of(RefundRequestStatus.REQUESTED,
            RefundRequestStatus.PROCESSING, RefundRequestStatus.FAILED, RefundRequestStatus.REVIEW_REQUIRED);

    private final RefundManagementService refunds;
    private final PaymentRepository payments;
    private final PaymentRefundRepository refundCases;
    private final JdbcTemplate db;

    public record RefundInput(@Positive Integer amountCents, @NotBlank @Size(max = 500) String reason) {}

    /** What was paid online, what has gone back already, and what can still be refunded. */
    public record RefundQuote(boolean paidOnline, int paidCents, int refundedCents, int availableCents, String currency,
                              boolean inProgress) {}

    @GetMapping
    @Transactional(readOnly = true)
    public RefundQuote quote(@PathVariable long spa, @PathVariable long booking) {
        requireBookingAt(spa, booking);
        var payment = payments.findFirstByBookingIdAndPaymentStatusIn(booking, PAID).orElse(null);
        boolean open = refundCases.existsByBookingIdAndStatusIn(booking, OPEN);
        if (payment == null) return new RefundQuote(false, 0, 0, 0, "INR", open);
        int paid = payment.getAmountCents() == null ? 0 : payment.getAmountCents();
        int refunded = payment.getRefundedCents() == null ? 0 : payment.getRefundedCents();
        return new RefundQuote(true, paid, refunded, refunds.refundableCents(booking), payment.getCurrency(), open);
    }

    @PostMapping
    public RefundResponseDto refund(@PathVariable long spa, @PathVariable long booking, @Valid @RequestBody RefundInput input) {
        requireBookingAt(spa, booking);
        return refunds.initiateByAdmin(booking, SecurityUtils.getCurrentUserId(), input.amountCents(), input.reason().strip(), false);
    }

    /** The booking must be this spa's: the path's spa is what access was checked against. */
    private void requireBookingAt(long spa, long booking) {
        Integer n = db.queryForObject("SELECT COUNT(*) FROM booking WHERE id=? AND spa_id=?", Integer.class, booking, spa);
        if (n == null || n == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found at this spa.");
    }
}
