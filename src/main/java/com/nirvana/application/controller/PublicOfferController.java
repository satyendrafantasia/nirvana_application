package com.nirvana.application.controller;

import com.nirvana.application.model.Coupon;
import com.nirvana.application.model.Spa;
import com.nirvana.application.model.enums.DiscountType;
import com.nirvana.application.repository.BookingRepository;
import com.nirvana.application.repository.CouponRepository;
import com.nirvana.application.repository.ServiceRepository;
import com.nirvana.application.repository.spec.SpaAddressSpecifications;
import org.springframework.web.bind.annotation.RequestParam;
import java.util.ArrayList;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import com.nirvana.application.service.impl.DynamicPricingService;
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

    private final ServiceRepository services;

    public record Treatment(long id, String name, int minutes, String currency, int priceCents, Integer offerPriceCents) {}
    public record CityOffer(Offer coupon, String locality, Integer usesPerGuest, List<Treatment> treatments) {}

    @GetMapping(value = "/api/offers", params = "city")
    @Transactional(readOnly = true)
    public List<CityOffer> byCity(@RequestParam String city) {
        if (city.isBlank() || city.length() > 100) return List.of();
        var active = coupons.findCityOffers(SpaAddressSpecifications.cityNames(city),
                OffsetDateTime.now());
        if (active.isEmpty()) return List.of();
        var ids = active.stream().map(c -> c.getSpa().getId()).distinct().toList();
        var menus = services.matchingTreatments(ids, "", "").stream()
                .collect(Collectors.groupingBy(s -> s.getSpa().getId()));
        var result = new ArrayList<CityOffer>();
        for (Coupon c : active) {
            var spa = c.getSpa();
            var treatments = new ArrayList<Treatment>();
            for (var service : menus.getOrDefault(spa.getId(), List.of())) {
                if (!DynamicPricingService.appliesToService(c, service)) continue;
                Integer price = service.getPriceCents() != null ? service.getPriceCents() : service.getBasePriceCents();
                if (price == null || price <= 0) continue;
                boolean singleVisitQualifies = (c.getMinOrderCents() == null || price >= c.getMinOrderCents())
                        && (service.getMinPersons() == null || service.getMinPersons() <= 1);
                int saving = DynamicPricingService.couponDiscount(c, price);
                if (saving <= 0) continue;
                treatments.add(new Treatment(service.getId(), service.getName(),
                        service.getDurationMinutes() != null ? service.getDurationMinutes() : service.getDurationMin(),
                        service.getCurrency(), price, singleVisitQualifies ? price - saving : null));
            }
            if (!treatments.isEmpty()) result.add(new CityOffer(offer(c), spa.getAddress().getLocality(),
                    c.getMaxUsesPerUser(), treatments));
        }
        return result;
    }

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
