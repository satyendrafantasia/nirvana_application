package com.nirvana.application.service;

import com.nirvana.application.model.Coupon;
import com.nirvana.application.model.enums.DiscountType;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;

/** The rules every discount code follows, whether Nirvana or a spa created it. */
public final class CouponTerms {
    private CouponTerms() {}

    public record Terms(DiscountType discountType, Integer percentOff, Integer amountOffCents, Integer maxDiscountCents,
                        Integer minOrderCents, OffsetDateTime validFrom, OffsetDateTime validTo,
                        Integer maxUsesPerUser, Integer maxUsesGlobal, Boolean active) {}

    public static String normaliseCode(String code) {
        return code.trim().toUpperCase(java.util.Locale.ROOT);
    }

    public static void apply(Coupon coupon, Terms t) {
        if (!t.validTo().isAfter(t.validFrom())) bad("validTo must be after validFrom.");
        Integer value = t.discountType() == DiscountType.PERCENTAGE ? t.percentOff() : t.amountOffCents();
        if (value == null)
            bad(t.discountType() == DiscountType.PERCENTAGE
                    ? "percentOff is required for a percentage coupon."
                    : "amountOffCents is required for a flat coupon.");
        coupon.setDiscountType(t.discountType());
        coupon.setDiscountValue(value);
        coupon.setMaxDiscountCents(t.maxDiscountCents());
        coupon.setMinOrderCents(t.minOrderCents());
        coupon.setValidFrom(t.validFrom());
        coupon.setValidTo(t.validTo());
        coupon.setMaxUsesPerUser(t.maxUsesPerUser());
        coupon.setMaxUsesGlobal(t.maxUsesGlobal());
        coupon.setActive(t.active() == null || t.active());
    }

    private static void bad(String message) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
