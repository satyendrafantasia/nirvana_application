package com.nirvana.application.service;

import com.nirvana.application.model.dto.*;

public interface RefundManagementService {

    RefundResponseDto requestRefund(Long bookingId, Long userId, RefundRequestDto request);

    RefundResponseDto approveOrProcessRefund(Long bookingId, Long adminUserId, AdminRefundDecisionRequest request);

    /** An admin refunds a booking without a customer request: opens the case and approves it at once. */
    RefundResponseDto initiateByAdmin(Long bookingId, Long adminUserId, Integer amountCents, String reason, boolean voucher);

    /** What can still be refunded on the booking's paid payment, after earlier refunds and vouchers; 0 if nothing was paid. */
    int refundableCents(Long bookingId);

    RefundResponseDto latestRefundForBooking(Long bookingId, Long userId);

    VoucherResponse issueVoucher(Long bookingId, Long adminUserId, VoucherIssueRequest request);
}
