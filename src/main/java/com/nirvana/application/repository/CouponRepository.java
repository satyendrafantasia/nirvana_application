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
