package com.nirvana.application.service.impl;

import com.nirvana.application.model.MediaAsset;
import com.nirvana.application.model.Spa;
import com.nirvana.application.model.dto.PagedResponse;
import com.nirvana.application.model.dto.SpaSummaryResponse;
import com.nirvana.application.model.enums.MediaType;
import com.nirvana.application.repository.MediaAssetRepository;
import com.nirvana.application.repository.SpaRepository;
import com.nirvana.application.repository.ServiceRepository;
import com.nirvana.application.model.dto.SpaSummaryResponse.MatchedTreatment;
import jakarta.persistence.criteria.*;
import com.nirvana.application.service.S3Service;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;


import java.util.List;
import java.util.Map;

import static com.nirvana.application.repository.spec.SpaAddressSpecifications.*;
import static com.nirvana.application.repository.spec.SpaSpecifications.*;

/**
 * Unified Spa search service.
 *
 * Supports:
 *  - city / country / locality filters (via embedded Address)
 *  - free text (name, locality, address, tags)
 *  - min rating
 *  - service-based search (id, name, category)
 *  - active + verified + KYC filtering
 *  - pagination
 *  - sorting (featured, rating, name, distance)
 *  - thumbnail via MediaAsset
 *
 * Radius and treatment constraints apply before sorting, counting and pagination.
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class SpaSearchService {

    private static final int MAX_PAGE_SIZE = 50;

    private final SpaRepository spaRepository;
    private final MediaAssetRepository mediaAssetRepository;
    private final ServiceRepository serviceRepository;
    private final S3Service s3Service;
    private final SpaLocationIndex locations;
    private final SearchBookingOffers bookingOffers;

    /**
     * Main search method to be wired to /api/spas.
     *
     * @param city             filter by city (optional)
     * @param countryCode      filter by countryCode (optional)
     * @param localityLike     filter by locality LIKE (optional)
     * @param freeText         text search on spa name/address/tags (optional)
     * @param minLat           manual geo bounding box minLat (optional)
     * @param maxLat           manual geo bounding box maxLat (optional)
     * @param minLon           manual geo bounding box minLon (optional)
     * @param maxLon           manual geo bounding box maxLon (optional)
     * @param minRating        minimum rating filter (optional)
     * @param serviceId        filter spas that offer this service id (optional)
     * @param serviceName      filter spas that offer service with this name (optional)
     * @param serviceCategory  filter spas that offer service in this category (optional)
     * @param centerLat        center latitude for geo distance sort (optional)
     * @param centerLon        center longitude for geo distance sort (optional)
     * @param radiusKm         radius in km for geo distance sort (optional)
     * @param sort             sort key: featured|rating_asc|rating_desc|name_asc|distance
     * @param page             page index (0-based)
     * @param size             page size
     */
    public PagedResponse<SpaSummaryResponse> searchSpas(
            String city,
            String countryCode,
            String localityLike,
            String freeText,
            String spaName,
            Double minLat,
            Double maxLat,
            Double minLon,
            Double maxLon,
            Float minRating,
            Long serviceId,
            String serviceName,
            String serviceCategory,
            Double centerLat,
            Double centerLon,
            Double radiusKm,
            String sort,
            Integer page,
            Integer size
    ) {
        return searchSpas(city, countryCode, localityLike, freeText, spaName, minLat, maxLat, minLon, maxLon, minRating, serviceId, serviceName, serviceCategory, centerLat, centerLon, radiusKm, sort, page, size, null);
    }

    /** As above; {@code maxPriceCents} keeps spas whose cheapest treatment (as shown on the card) costs at most that. */
    public PagedResponse<SpaSummaryResponse> searchSpas(
            String city,
            String countryCode,
            String localityLike,
            String freeText,
            String spaName,
            Double minLat,
            Double maxLat,
            Double minLon,
            Double maxLon,
            Float minRating,
            Long serviceId,
            String serviceName,
            String serviceCategory,
            Double centerLat,
            Double centerLon,
            Double radiusKm,
            String sort,
            Integer page,
            Integer size,
            Integer maxPriceCents) {
        return searchSpas(city, countryCode, localityLike, freeText, spaName, minLat, maxLat, minLon, maxLon, minRating, serviceId, serviceName, serviceCategory, centerLat, centerLon, radiusKm, sort, page, size, maxPriceCents, null);
    }

    /** As above; {@code openNow} keeps spas whose listed hours include this moment (India time). */
    public PagedResponse<SpaSummaryResponse> searchSpas(
            String city,
            String countryCode,
            String localityLike,
            String freeText,
            String spaName,
            Double minLat,
            Double maxLat,
            Double minLon,
            Double maxLon,
            Float minRating,
            Long serviceId,
            String serviceName,
            String serviceCategory,
            Double centerLat,
            Double centerLon,
            Double radiusKm,
            String sort,
            Integer page,
            Integer size,
            Integer maxPriceCents,
            Boolean openNow) {
        return searchSpas(city, countryCode, localityLike, freeText, spaName, minLat, maxLat, minLon, maxLon,
                minRating, serviceId, serviceName, serviceCategory, centerLat, centerLon, radiusKm, sort, page, size,
                maxPriceCents, openNow, null);
    }

    public PagedResponse<SpaSummaryResponse> searchSpas(
            String city,
            String countryCode,
            String localityLike,
            String freeText,
            String spaName,
            Double minLat,
            Double maxLat,
            Double minLon,
            Double maxLon,
            Float minRating,
            Long serviceId,
            String serviceName,
            String serviceCategory,
            Double centerLat,
            Double centerLon,
            Double radiusKm,
            String sort,
            Integer page,
            Integer size,
            Integer maxPriceCents,
            Boolean openNow, String term) {
        int pageNumber = (page == null || page < 0) ? 0 : page;
        int pageSize = (size == null || size <= 0) ? 10 : Math.min(size, MAX_PAGE_SIZE);

        // base spec (true) + global business rules
        Specification<Spa> spec = (root, query, cb) -> cb.conjunction();
        spec = spec.and(isActiveAndVerifiedAndKycOk());

        // address-based filters (using embedded Address)
        if (StringUtils.hasText(city)) {
            spec = spec.and(location(city.trim()));
        }
        if (StringUtils.hasText(countryCode)) {
            spec = spec.and(countryCodeEquals(countryCode.trim()));
        }
        if (StringUtils.hasText(localityLike)) {
            spec = spec.and(localityLike(localityLike.trim()));
        }
        if (StringUtils.hasText(freeText)) {
            spec = spec.and(freeText(freeText.trim()));
        }

        if (StringUtils.hasText(spaName)) {
            spec = spec.and(named(spaName.strip()));
        }

        // manual bounding box filters (if provided explicitly)
        spec = spec.and(withinLatLonBox(minLat, maxLat, minLon, maxLon));

        // rating
        spec = spec.and(ratingAtLeast(minRating));

        // service-based filters
        spec = spec.and(hasServiceId(serviceId));
        spec = spec.and(hasServiceCategory(serviceCategory));
        String treatment = StringUtils.hasText(serviceName) ? serviceName.strip() :
                StringUtils.hasText(term) ? term.strip() : "";
        String needle = treatment.toLowerCase(java.util.Locale.ROOT);
        if (!needle.isEmpty()) {
            Specification<Spa> offers = (root, query, cb) -> cb.isNotNull(lowestPrice(root, query, cb, needle));
            spec = spec.and(StringUtils.hasText(serviceName) ? offers : offers.or(named(term.strip())));
        }
        boolean priceOrder = "price_asc".equals(sort);
        if (maxPriceCents != null || priceOrder) {
            spec = spec.and((root, query, cb) -> {
                Expression<Integer> price = lowestPrice(root, query, cb, needle);
                if (!needle.isEmpty() && !StringUtils.hasText(serviceName))
                    price = cb.coalesce(price, lowestPrice(root, query, cb, ""));
                if (priceOrder && query.getResultType() != Long.class)
                    query.orderBy(cb.asc(price), cb.asc(root.get("id")));
                return maxPriceCents == null ? cb.isNotNull(price) : cb.le(price, maxPriceCents);
            });
        }

        if (Boolean.TRUE.equals(openNow)) {
            var local = java.time.ZonedDateTime.now(java.time.ZoneId.of("Asia/Kolkata"));
            var time = local.toLocalTime();
            var today = local.getDayOfWeek();
            spec = spec.and((root, query, cb) -> {
                var open = root.<java.time.LocalTime>get("openTimeLocal");
                var close = root.<java.time.LocalTime>get("closeTimeLocal");
                var day = query.subquery(Integer.class);
                var d = day.correlate(root).join("workingDays");
                day.select(cb.literal(1)).where(cb.equal(d, today));
                return cb.and(cb.isNotNull(open), cb.isNotNull(close), cb.exists(day),
                        cb.or(
                                // Same-day hours, e.g. 10:00-21:00
                                cb.and(cb.lessThan(open, close), cb.lessThanOrEqualTo(open, time), cb.greaterThan(close, time)),
                                // Past midnight, e.g. 18:00-02:00
                                cb.and(cb.greaterThan(open, close), cb.or(cb.lessThanOrEqualTo(open, time), cb.greaterThan(close, time)))));
            });
        }

        boolean nearby = centerLat != null && centerLon != null && radiusKm != null && radiusKm > 0;
        boolean nearest = nearby && "distance".equals(sort);
        if (nearby) {
            spec = spec.and((root, query, cb) -> {
                var addr = root.get("address");
                var here = cb.function("point", Object.class, cb.literal(centerLon), cb.literal(centerLat));
                var there = cb.function("point", Object.class, addr.get("longitude"), addr.get("latitude"));
                var meters = cb.function("st_distance_sphere", Double.class, here, there);
                if (nearest && query.getResultType() != Long.class)
                    query.orderBy(cb.asc(meters), cb.asc(root.get("id")));
                return cb.le(meters, radiusKm * 1000);
            });
        }
        Sort order = priceOrder || nearest ? Sort.unsorted() : buildSort(sort);
        var location = readLocation(city);
        var cities = location == null ? java.util.Set.<String>of() : location.query().cityNames();
        var promotions = bookingOffers.matching(cities, needle, !StringUtils.hasText(serviceName),
                serviceId, serviceCategory, maxPriceCents);
        if (!promotions.isEmpty() && (sort == null || sort.isBlank() || "featured".equalsIgnoreCase(sort))) {
            var tieBreakers = order;
            spec = spec.and((root, query, cb) -> {
                if (query.getResultType() != Long.class) {
                    var orders = new java.util.ArrayList<jakarta.persistence.criteria.Order>();
                    orders.add(cb.asc(cb.selectCase().when(root.get("id").in(promotions.keySet()), 0).otherwise(1)));
                    orders.addAll(org.springframework.data.jpa.repository.query.QueryUtils.toOrders(tieBreakers, root, cb));
                    if (tieBreakers.getOrderFor("id") == null) orders.add(cb.asc(root.get("id")));
                    query.orderBy(orders);
                }
                return cb.conjunction();
            });
            order = Sort.unsorted();
        }
        var result = spaRepository.findAll(spec, PageRequest.of(pageNumber, pageSize, order));
        return summarize(result, needle, serviceId, serviceCategory, nearby ? centerLat : null, centerLon, promotions);
    }

    public static String shortTreatmentName(String term) {
        return term.endsWith(" massage") ? term.substring(0, term.length() - " massage".length()).strip() : term;
    }

    private static Subquery<Integer> lowestPrice(Root<Spa> spa, CriteriaQuery<?> query, CriteriaBuilder cb, String needle) {
        var sub = query.subquery(Integer.class);
        var svc = sub.from(com.nirvana.application.model.Service.class);
        var price = cb.coalesce(svc.<Integer>get("priceCents"), svc.<Integer>get("basePriceCents"));
        return sub.select(cb.min(price)).where(cb.equal(svc.get("spa"), spa), cb.isTrue(svc.get("isActive")),
                cb.isTrue(svc.get("isVisibleOnMarketplace")), needle.isEmpty() ? cb.conjunction() :
                        cb.or(cb.gt(cb.locate(cb.lower(svc.get("name")), needle), 0),
                                cb.equal(cb.lower(svc.get("name")), shortTreatmentName(needle))));
    }

    /** What the "Area or city" text was read as: a label, and a note when the search was widened. */
    public SpaLocationIndex.Resolved readLocation(String text) {
        return StringUtils.hasText(text) ? locations.resolve(text.trim()) : null;
    }

    /**
     * Spas in the place a guest typed: "gurgaon", "gugaon sector 46", "dlf phase 3 gurgaon".
     * The city may be misspelt or go by its other name; sectors, phases and localities are looked
     * for in the address. If no spa in the city has them, the whole city is shown.
     */
    private Specification<Spa> location(String text) {
        SpaLocationIndex.Resolved found = locations.resolve(text);
        LocationQuery.Parsed q = found.query();
        // A city written exactly as stored still matches a spa listed in the last couple of minutes.
        Specification<Spa> asTyped = cityEquals(text);
        if (!q.hasPlaces()) {
            if (!q.hasCity()) return asTyped;
            return (root, query, cb) -> cb.lower(cb.trim(root.get("address").get("city"))).in(q.cityNames());
        }
        if (found.relaxed()) {
            return (root, query, cb) -> cb.lower(cb.trim(root.get("address").get("city"))).in(q.cityNames());
        }
        if (found.spaIds().isEmpty()) return asTyped;
        var ids = List.copyOf(found.spaIds());
        Specification<Spa> inPlace = (root, query, cb) -> root.get("id").in(ids);
        return inPlace.or(asTyped);
    }

    /**
     * Spas whose name fits what was typed, forgiving a typo, word order, a half-typed word, a joined
     * or split name, and a city or area typed alongside ("golden spa gurgaon").
     */
    private Specification<Spa> named(String text) {
        String needle = text.toLowerCase(java.util.Locale.ROOT);
        // The name as typed still matches a spa listed in the last couple of minutes.
        Specification<Spa> asTyped = (root, query, cb) -> cb.gt(cb.locate(cb.lower(root.get("name")), needle), 0);
        var ids = locations.matchingName(text);
        if (ids == null || ids.isEmpty()) return asTyped;
        var list = List.copyOf(ids);
        Specification<Spa> fits = (root, query, cb) -> root.get("id").in(list);
        return fits.or(asTyped);
    }

    public PagedResponse<SpaSummaryResponse> featured(String city, int page, int size) {
        var selection = isActiveAndVerifiedAndKycOk().and(cityEquals(city))
                .and((root, query, cb) -> cb.isTrue(root.get("isFeatured")));
        var order = Sort.by(Sort.Order.desc("ratingAvg"), Sort.Order.desc("ratingCount"), Sort.Order.asc("id"));
        return summarize(spaRepository.findAll(selection, PageRequest.of(page, size, order)), "", null, null, null, null, Map.of());
    }

    private PagedResponse<SpaSummaryResponse> summarize(Page<Spa> page, String needle, Long serviceId, String category, Double lat, Double lon,
                                                        Map<Long, SpaSummaryResponse.BookingOffer> promotions) {
        var ids = page.getContent().stream().map(Spa::getId).toList();
        Map<Long, MatchedTreatment> menus = new java.util.HashMap<>();
        Map<Long, MatchedTreatment> matches = new java.util.HashMap<>();
        Map<Long, SpaSummaryResponse.ReviewRating> ratings = new java.util.HashMap<>();
        if (!ids.isEmpty()) {
            // The query orders public, active treatments by price, then ID for ties.
            String shortName = shortTreatmentName(needle);
            for (var service : serviceRepository.matchingTreatments(ids, "", "")) {
                Long spaId = service.getSpa().getId();
                Integer price = service.getPriceCents() != null ? service.getPriceCents() : service.getBasePriceCents();
                Integer minutes = service.getDurationMinutes() != null ? service.getDurationMinutes() : service.getDurationMin();
                if (price == null || minutes == null || minutes <= 0) continue;
                var treatment = new MatchedTreatment(service.getId(), service.getName(), price, service.getCurrency(), minutes);
                menus.putIfAbsent(spaId, treatment);
                String name = service.getName().toLowerCase(java.util.Locale.ROOT);
                if ((!needle.isEmpty() || serviceId != null || StringUtils.hasText(category))
                        && (serviceId == null || serviceId.equals(service.getId()))
                        && (!StringUtils.hasText(category) || category.equalsIgnoreCase(service.getCategory()))
                        && (name.contains(needle) || name.equals(shortName)))
                    matches.putIfAbsent(spaId, treatment);
            }
            for (var rating : spaRepository.storedRatings(ids))
                ratings.put(rating.getSpaId(), new SpaSummaryResponse.ReviewRating(rating.getRating(), rating.getReviewCount()));
        }
        var content = page.getContent().stream().map(s -> {
            Double distance = lat == null ? null : distanceKm(lat, lon, s.getAddress().getLatitude().doubleValue(),
                    s.getAddress().getLongitude().doubleValue());
            return toSummary(s, distance, menus.get(s.getId()), matches.get(s.getId()), promotions.get(s.getId()), ratings.get(s.getId()));
        }).toList();
        return new PagedResponse<>(content, page.getNumber(), page.getSize(), page.getTotalElements(), page.getTotalPages());
    }

    private static double distanceKm(double lat, double lon, double otherLat, double otherLon) {
        double h = Math.pow(Math.sin(Math.toRadians(otherLat - lat) / 2), 2) + Math.cos(Math.toRadians(lat))
                * Math.cos(Math.toRadians(otherLat)) * Math.pow(Math.sin(Math.toRadians(otherLon - lon) / 2), 2);
        return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
    }

    static Sort buildSort(String sort) {
        if (sort == null || sort.isBlank()) {
            return Sort.by(
                    Sort.Order.desc("isFeatured"),
                    Sort.Order.desc("ratingAvg"),
                    Sort.Order.desc("ratingCount"),
                    Sort.Order.asc("name")
            );
        }

        return switch (sort.toLowerCase(java.util.Locale.ROOT)) {
            case "rating_asc" -> Sort.by(Sort.Order.asc("ratingAvg"));
            case "rating_desc" -> Sort.by(Sort.Order.desc("ratingAvg"));
            case "featured" -> Sort.by(
                    Sort.Order.desc("isFeatured"),
                    Sort.Order.desc("ratingAvg"),
                    Sort.Order.desc("ratingCount"), Sort.Order.asc("id")
            );
            case "name_asc" -> Sort.by(Sort.Order.asc("name"));
            case "distance" ->
                // A radius search sets its distance order on the criteria query.
                    Sort.unsorted();
            default -> Sort.by(
                    Sort.Order.desc("isFeatured"),
                    Sort.Order.desc("ratingAvg"),
                    Sort.Order.desc("ratingCount"),
                    Sort.Order.asc("name")
            );
        };
    }

    private SpaSummaryResponse toSummary(Spa spa, Double distanceKm, MatchedTreatment menu, MatchedTreatment match,
                                         SpaSummaryResponse.BookingOffer offer, SpaSummaryResponse.ReviewRating googleRating) {
        var thumbnailAsset = mediaAssetRepository
                .findFirstBySpaIdAndMediaTypeOrderByPositionAscIdAsc(spa.getId(), MediaType.IMAGE);

        String thumbnail = null;
        if (thumbnailAsset.isPresent()) {
            thumbnail = s3Service.getSpaMediaUrl(spa.getId(), MediaType.IMAGE, thumbnailAsset.get().getObjectKey());
        }
        // Otherwise a linked photo, such as the Google Maps photo a lead spa was onboarded with.
        if (thumbnail == null) {
            try {
                thumbnail = com.nirvana.application.utils.JsonUtils.toStringList(spa.getImagesJson()).stream().findFirst().orElse(null);
            } catch (RuntimeException unreadable) {
                thumbnail = null;
            }
        }

        // Assuming Spa has embedded Address: spa.getAddress().getCity(), etc.
        String city = spa.getAddress() != null ? spa.getAddress().getCity() : null;
        String state = spa.getAddress() != null ? spa.getAddress().getState() : null;

        return new SpaSummaryResponse(
                spa.getId(),
                spa.getName(),
                city,
                state,
                spa.getRatingAvg(),
                spa.getRatingCount(),
                thumbnail,
                menu == null ? null : menu.priceCents(),
                distanceKm, spa.getBookingMode(),
                spa.getAddress() == null ? null
                        : AddressArea.area(spa.getAddress().getLocality(), spa.getAddress().getAddressLine(), city),
                spa.getAddress() == null ? null
                        : spa.getAddress().getFormattedAddress() != null ? spa.getAddress().getFormattedAddress() : spa.getAddress().getAddressLine(),
                Boolean.TRUE.equals(spa.getIsFeatured()), match, offer, menu, googleRating
        );
    }
}
