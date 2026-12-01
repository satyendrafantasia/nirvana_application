package com.nirvana.application.repository;


import com.nirvana.application.model.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface UserRepository extends JpaRepository<User, Long>,
        org.springframework.data.jpa.repository.JpaSpecificationExecutor<User> {

    User findByUsername(String username);

    boolean existsByUsername(String username);

    @org.springframework.transaction.annotation.Transactional
    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("update User u set u.password=:marked where u.id=:id and u.password=:original")
    int markLegacyBcrypt(@org.springframework.data.repository.query.Param("id") Long id,
                         @org.springframework.data.repository.query.Param("original") String original,
                         @org.springframework.data.repository.query.Param("marked") String marked);

    java.util.Optional<User> findByEmail(String email);

    java.util.Optional<User> findByPhone(String phone);

    boolean existsByPhone(String phone);

    boolean existsByEmail(String email);

    long countByDataErasureRequestedAtIsNotNullAndDataErasedAtIsNull();

    @org.springframework.transaction.annotation.Transactional
    @org.springframework.data.jpa.repository.Modifying(flushAutomatically = true)
    @org.springframework.data.jpa.repository.Query(value = """
            UPDATE app_user SET last_login_at=GREATEST(COALESCE(last_login_at,UTC_TIMESTAMP(6)),UTC_TIMESTAMP(6))
            WHERE id=:userId AND data_erased_at IS NULL
            """, nativeQuery = true)
    void recordSignIn(@org.springframework.data.repository.query.Param("userId") long userId);

    /** Atomic balance change, so concurrent bookings for one customer cannot lose points. */
    @org.springframework.data.jpa.repository.Modifying(flushAutomatically = true)
    @org.springframework.data.jpa.repository.Query(
            "update User u set u.loyaltyPoints = coalesce(u.loyaltyPoints, 0) + :points where u.id = :userId")
    int addLoyaltyPoints(@org.springframework.data.repository.query.Param("userId") Long userId,
                         @org.springframework.data.repository.query.Param("points") int points);

    @org.springframework.data.jpa.repository.Query("""
            select count(distinct u) from User u join u.roles r
            where r in :roles and u.isActive = true and u.dataErasedAt is null""")
    long countActiveWithAnyRole(@org.springframework.data.repository.query.Param("roles") java.util.Collection<String> roles);

    /**
     * Locks the active admin accounts for the rest of the transaction, so two admins removing each other
     * at the same moment can't both pass the "another admin is left" check.
     */
    @org.springframework.data.jpa.repository.Query(value = """
            SELECT DISTINCT u.id FROM app_user u JOIN user_roles r ON r.user_id = u.id
            WHERE r.role IN (:roles) AND u.is_active = 1 AND u.data_erased_at IS NULL
            FOR UPDATE""", nativeQuery = true)
    java.util.List<Long> lockActiveWithAnyRole(@org.springframework.data.repository.query.Param("roles") java.util.Collection<String> roles);
}
