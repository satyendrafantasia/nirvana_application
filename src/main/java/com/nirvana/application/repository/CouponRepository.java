package com.nirvana.application.repository;

import com.nirvana.application.model.Coupon;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface CouponRepository extends JpaRepository<Coupon, Long> {

    /**
     * Locks the coupon row so two checkouts cannot both take the last remaining use.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from Coupon c where upper(c.code) = upper(:code)")
    Optional<Coupon> findByCodeForUpdate(@Param("code") String code);

    boolean existsByCodeIgnoreCase(String code);

    java.util.List<Coupon> findBySpa_IdOrderByIdDesc(Long spaId);

    String LIVE_BOOKING_OFFERS = """
            select c from Coupon c join fetch c.spa s
            where s.bookingMode = 'INSTANT'
              and c.showOnOffers = true and c.active = true and c.validFrom <= :now and c.validTo >= :now
              and s.isActive = true and s.isVerified = true and s.kycStatus = com.nirvana.application.model.enums.KycStatus.APPROVED
              and (c.maxUsesGlobal is null or c.maxUsesGlobal > (select count(b) from Booking b where b.coupon = c
                   and b.status <> com.nirvana.application.model.enums.BookingStatus.CANCELLED))
            """;
    String OFFER_ORDER = " order by c.validTo, c.id";

    @Query(LIVE_BOOKING_OFFERS + OFFER_ORDER)
    java.util.List<Coupon> findLiveBookingOffers(@Param("now") java.time.OffsetDateTime now);

    @Query(LIVE_BOOKING_OFFERS + " and lower(trim(s.address.city)) in :cities" + OFFER_ORDER)
    java.util.List<Coupon> findCityOffers(@Param("cities") java.util.Set<String> cities, @Param("now") java.time.OffsetDateTime now);

    /** Spa codes their owners chose to publish, live right now, at spas that are open for bookings. */
    @Query("""
            select c from Coupon c join fetch c.spa s
            where c.showOnOffers = true and c.active = true and c.validFrom <= :now and c.validTo >= :now
              and s.isActive = true and s.isVerified = true
              and s.kycStatus = com.nirvana.application.model.enums.KycStatus.APPROVED
            order by c.validTo asc""")
    java.util.List<Coupon> findPublicOffers(@Param("now") java.time.OffsetDateTime now,
                                            org.springframework.data.domain.Pageable page);
}
