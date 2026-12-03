package com.nirvana.application.controller;

import com.nirvana.application.model.Coupon;
import com.nirvana.application.model.Spa;
import com.nirvana.application.model.enums.DiscountType;
import com.nirvana.application.repository.BookingRepository;
import com.nirvana.application.repository.CouponRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * The public Offers page: discount codes that spa owners chose to publish. Private codes (the default),
 * referral rewards and admin codes never appear here.
 */
@RestController
@RequiredArgsConstructor
public class PublicOfferController {

    private static final int MOST = 60;

    private final CouponRepository coupons;
    private final BookingRepository bookings;

    public record Offer(String code, DiscountType discountType, Integer percentOff, Integer amountOffCents,
                        Integer maxDiscountCents, Integer minOrderCents, OffsetDateTime validTo,
                        boolean someTreatmentsOnly, long spaId, String spaName, String spaCity) {}

    @GetMapping("/api/offers")
    @Transactional(readOnly = true)
    public List<Offer> offers() {
        return coupons.findPublicOffers(OffsetDateTime.now(), PageRequest.of(0, MOST)).stream()
                .filter(c -> c.getMaxUsesGlobal() == null || bookings.countCouponUses(c.getId()) < c.getMaxUsesGlobal())
                .map(PublicOfferController::offer)
                .toList();
    }

    private static Offer offer(Coupon c) {
        boolean percentage = c.getDiscountType() == DiscountType.PERCENTAGE;
        Spa spa = c.getSpa();
        String services = c.getAppliesToServicesJson();
        return new Offer(c.getCode(), c.getDiscountType(),
                percentage ? c.getDiscountValue() : null, percentage ? null : c.getDiscountValue(),
                c.getMaxDiscountCents(), c.getMinOrderCents(), c.getValidTo(),
                services != null && !services.isBlank() && !"[]".equals(services.strip()),
                spa.getId(), spa.getName(), spa.getAddress() == null ? null : spa.getAddress().getCity());
    }
}
