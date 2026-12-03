package com.nirvana.application.controller;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.model.Coupon;
import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.model.enums.DiscountType;
import com.nirvana.application.repository.BookingRepository;
import com.nirvana.application.repository.CouponRepository;
import com.nirvana.application.repository.ServiceRepository;
import com.nirvana.application.repository.SpaRepository;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.AuditTrailService;
import com.nirvana.application.service.CouponTerms;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * A spa's own discount codes. They work only at that spa (and, optionally, only for some of its treatments).
 * The discount comes out of the spa's takings: payouts are worked out from what the customer actually paid.
 */
@RestController
@RequestMapping("/api/owner/spas/{spa}/coupons")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.spa(#spa)")
public class OwnerCouponController {

    private final CouponRepository coupons;
    private final BookingRepository bookings;
    private final SpaRepository spas;
    private final ServiceRepository services;
    private final AuditTrailService audit;
    private final ObjectMapper json;

    /** percentOff for PERCENTAGE coupons, amountOffCents for FLAT ones. Null limits mean unlimited; no serviceIds means every treatment. */
    public record CouponInput(
            @NotBlank @Size(min = 3, max = 32) @Pattern(regexp = "[A-Za-z0-9_-]+", message = "use letters, digits, - or _ only") String code,
            @NotNull DiscountType discountType,
            @Min(1) @Max(90) Integer percentOff,
            @Min(100) Integer amountOffCents,
            @Min(100) Integer maxDiscountCents,
            @Min(0) Integer minOrderCents,
            @NotNull OffsetDateTime validFrom,
            @NotNull OffsetDateTime validTo,
            @Min(1) Integer maxUsesPerUser,
            @Min(1) Integer maxUsesGlobal,
            @Size(max = 50) List<@NotNull Long> serviceIds,
            Boolean active,
            Boolean showOnOffers) {}

    public record CouponView(Long id, String code, DiscountType discountType, Integer percentOff, Integer amountOffCents,
                             Integer maxDiscountCents, Integer minOrderCents, OffsetDateTime validFrom, OffsetDateTime validTo,
                             Integer maxUsesPerUser, Integer maxUsesGlobal, List<Long> serviceIds, boolean active,
                             long timesUsed, String state, boolean showOnOffers) {}

    @GetMapping
    @Transactional(readOnly = true)
    public List<CouponView> list(@PathVariable long spa) {
        return coupons.findBySpa_IdOrderByIdDesc(spa).stream().map(this::view).toList();
    }

    @PostMapping
    @Transactional
    public CouponView create(@PathVariable long spa, @Valid @RequestBody CouponInput input) {
        String code = CouponTerms.normaliseCode(input.code());
        if (coupons.existsByCodeIgnoreCase(code))
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "The code " + code + " is already taken on Nirvana. Try another, for example with your spa's name in it.");
        Coupon coupon = new Coupon();
        coupon.setCode(code);
        coupon.setSpa(spas.findById(spa).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Spa not found.")));
        apply(spa, coupon, input);
        Coupon saved = coupons.save(coupon);
        audit.record(AdminActionType.CREATE, "COUPON", saved.getId(), SecurityUtils.getCurrentUserId(), null, state(saved), null);
        return view(saved);
    }

    /** Changes a coupon's terms, or turns it off with active=false. The code itself is fixed. */
    @PutMapping("/{id}")
    @Transactional
    public CouponView update(@PathVariable long spa, @PathVariable long id, @Valid @RequestBody CouponInput input) {
        Coupon coupon = coupons.findById(id)
                .filter(c -> c.getSpa() != null && c.getSpa().getId() == spa)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Coupon not found at this spa."));
        if (!coupon.getCode().equalsIgnoreCase(input.code().trim()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A coupon code can't be changed. Create a new coupon instead.");
        Map<String, Object> before = state(coupon);
        apply(spa, coupon, input);
        Coupon saved = coupons.save(coupon);
        audit.record(AdminActionType.UPDATE, "COUPON", saved.getId(), SecurityUtils.getCurrentUserId(), before, state(saved), null);
        return view(saved);
    }

    private void apply(long spa, Coupon coupon, CouponInput input) {
        if (input.discountType() == DiscountType.FLAT && input.maxDiscountCents() != null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A maximum discount only applies to percentage coupons.");
        CouponTerms.apply(coupon, new CouponTerms.Terms(input.discountType(), input.percentOff(), input.amountOffCents(),
                input.maxDiscountCents(), input.minOrderCents(), input.validFrom(), input.validTo(),
                input.maxUsesPerUser(), input.maxUsesGlobal(), input.active()));
        coupon.setAppliesToServicesJson(serviceIds(spa, input.serviceIds()));
        // Left out (older clients) keeps the current choice; new codes stay private unless the owner opts in.
        if (input.showOnOffers() != null) coupon.setShowOnOffers(input.showOnOffers());
    }

    /** Only this spa's own treatments; an empty choice means all of them. */
    private String serviceIds(long spa, List<Long> wanted) {
        if (wanted == null || wanted.isEmpty()) return null;
        Set<Long> own = new TreeSet<>();
        services.findBySpa_IdOrderByNameAsc(spa).forEach(s -> own.add(s.getId()));
        Set<Long> chosen = new TreeSet<>(wanted);
        if (!own.containsAll(chosen))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose treatments from this spa only.");
        try {
            return json.writeValueAsString(chosen);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private List<Long> serviceIds(Coupon c) {
        String value = c.getAppliesToServicesJson();
        if (value == null || value.isBlank()) return List.of();
        try {
            List<Long> ids = new ArrayList<>();
            json.readTree(value).forEach(n -> ids.add(n.asLong()));
            return ids;
        } catch (JsonProcessingException e) {
            return List.of();
        }
    }

    private Map<String, Object> state(Coupon c) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("code", c.getCode());
        s.put("discountType", c.getDiscountType().name());
        s.put("discountValue", c.getDiscountValue());
        s.put("validFrom", String.valueOf(c.getValidFrom()));
        s.put("validTo", String.valueOf(c.getValidTo()));
        s.put("active", c.isActive());
        s.put("showOnOffers", c.isShowOnOffers());
        return s;
    }

    private CouponView view(Coupon c) {
        boolean percentage = c.getDiscountType() == DiscountType.PERCENTAGE;
        long used = bookings.countCouponUses(c.getId());
        OffsetDateTime now = OffsetDateTime.now();
        String state = !c.isActive() ? "OFF"
                : now.isBefore(c.getValidFrom()) ? "SCHEDULED"
                : now.isAfter(c.getValidTo()) ? "EXPIRED"
                : c.getMaxUsesGlobal() != null && used >= c.getMaxUsesGlobal() ? "USED_UP"
                : "LIVE";
        return new CouponView(c.getId(), c.getCode(), c.getDiscountType(),
                percentage ? c.getDiscountValue() : null, percentage ? null : c.getDiscountValue(),
                c.getMaxDiscountCents(), c.getMinOrderCents(), c.getValidFrom(), c.getValidTo(),
                c.getMaxUsesPerUser(), c.getMaxUsesGlobal(), serviceIds(c), c.isActive(), used, state, c.isShowOnOffers());
    }
}
