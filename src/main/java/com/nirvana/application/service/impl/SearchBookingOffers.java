package com.nirvana.application.service.impl;

import com.nirvana.application.model.dto.SpaSummaryResponse.BookingOffer;
import com.nirvana.application.repository.CouponRepository;
import com.nirvana.application.repository.ServiceRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
class SearchBookingOffers {
    private final CouponRepository coupons;
    private final ServiceRepository services;

    Map<Long, BookingOffer> matching(Set<String> cities, String needle, boolean nameOrTreatment,
                                     Long serviceId, String category, Integer maxPrice) {
        var now = OffsetDateTime.now();
        var active = cities.isEmpty() ? coupons.findLiveBookingOffers(now) : coupons.findCityOffers(cities, now);
        if (active.isEmpty()) return Map.of();
        var ids = active.stream().map(c -> c.getSpa().getId()).distinct().toList();
        var menus = services.matchingTreatments(ids, "", "").stream()
                .collect(Collectors.groupingBy(service -> service.getSpa().getId()));
        Map<Long, BookingOffer> best = new HashMap<>();
        for (var coupon : active) {
            var spa = coupon.getSpa();
            boolean nameMatches = nameOrTreatment && spa.getName().toLowerCase(Locale.ROOT).contains(needle);
            for (var service : menus.getOrDefault(spa.getId(), List.of())) {
                String name = service.getName().toLowerCase(Locale.ROOT);
                if (!nameMatches && !name.contains(needle) && !name.equals(SpaSearchService.shortTreatmentName(needle))) continue;
                if (serviceId != null && !serviceId.equals(service.getId())) continue;
                if (category != null && !category.isBlank() && !category.equalsIgnoreCase(service.getCategory())) continue;
                if (!DynamicPricingService.appliesToService(coupon, service)) continue;
                Integer price = service.getPriceCents() != null ? service.getPriceCents() : service.getBasePriceCents();
                if (price == null || price <= 0 || (maxPrice != null && price > maxPrice)) continue;
                // Quote a treatment that a single guest can actually use at the advertised price.
                if ((coupon.getMinOrderCents() != null && price < coupon.getMinOrderCents())
                        || (service.getMinPersons() != null && service.getMinPersons() > 1)) continue;
                int saving = DynamicPricingService.couponDiscount(coupon, price);
                var current = best.get(spa.getId());
                if (saving > 0 && (current == null || saving > current.savingCents())) {
                    int minutes = service.getDurationMinutes() != null ? service.getDurationMinutes() : service.getDurationMin();
                    best.put(spa.getId(), new BookingOffer(coupon.getCode(), service.getId(), service.getName(),
                            service.getCurrency(), minutes, price, saving));
                }
            }
        }
        return best;
    }
}
