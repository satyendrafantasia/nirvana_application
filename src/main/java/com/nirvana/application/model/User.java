package com.nirvana.application.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.Set;


@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@Entity
@Table(name = "app_user", indexes = {
        @Index(name = "idx_appuser_email", columnList = "email"),
        @Index(name = "idx_appuser_phone", columnList = "phone"),
        @Index(name = "idx_appuser_referral", columnList = "referral_code")
})
public class User extends BaseEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(unique = true)
    private String phone;

    @Column(unique = true)
    private String email;

    private String name;
    private String lastName;
    private String displayName;
    @Column(name = "home_city", length = 100)
    private String homeCity;
    private String username;
    @Column(nullable = false)
    private String password; // encoded

    @Column(nullable = false)
    @Builder.Default
    private boolean active = true;



    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(nullable = false)
    private Role role;

    // store simple role names like ROLE_USER, ROLE_ADMIN
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "user_roles", joinColumns = @JoinColumn(name = "user_id"))
    @Column(name = "role")
    private Set<String> roles;

    @OneToMany(mappedBy = "user", fetch = FetchType.LAZY)
    private List<UserFavoriteSpa> favoriteSpas;

    @OneToMany(mappedBy = "user", fetch = FetchType.LAZY)
    private List<UserFavoriteTherapist> favoriteTherapists;

    @OneToMany(mappedBy = "user", fetch = FetchType.LAZY)
    private List<UserMembership> memberships;

    @OneToMany(mappedBy = "user", fetch = FetchType.LAZY)
    private List<NotificationLog> notifications;




    // security / auth
    @Column(name = "password_hash")
    private String passwordHash;
    @Column(name = "password_salt")
    private String passwordSalt;
    @Column(name = "mfa_enabled", nullable = false)
    @Builder.Default
    private Boolean mfaEnabled = false;
    // The sign-in update owns this column. A profile loaded before login must preserve its new timestamp.
    @Column(name = "last_login_at", updatable = false)
    private OffsetDateTime lastLoginAt;
    /** Access tokens issued before this moment are no longer accepted. */
    @Column(name = "credentials_changed_at")
    private OffsetDateTime credentialsChangedAt;

    // verification & identity
    @Column(name = "phone_verified", nullable = false)
    @Builder.Default
    private Boolean phoneVerified = false;
    @Column(name = "email_verified", nullable = false)
    @Builder.Default
    private Boolean emailVerified = false;
    @Column(name = "profile_image_url", length = 1000)
    private String profileImageUrl;

    // locale & preferences
    @Column(name = "timezone", nullable = false)
    @Builder.Default
    private String timezone = "UTC";
    private String locale; // en_IN, en_US
    @Column(name = "preferred_contact_method")
    private String preferredContactMethod; // "phone","email","whatsapp"
    /** When the guest agreed to booking updates on WhatsApp; null means they haven't. */
    @Column(name = "whatsapp_updates_at")
    private OffsetDateTime whatsappUpdatesAt;
    @Column(name = "marketing_opt_in", nullable = false)
    @Builder.Default
    private Boolean marketingOptIn = true;
    @Column(name = "privacy_consent_version", length = 64)
    private String privacyConsentVersion;
    @Column(name = "privacy_consented_at")
    private OffsetDateTime privacyConsentedAt;
    @Column(name = "consent_source", length = 128)
    private String consentSource;
    @Column(name = "data_erasure_requested_at")
    private OffsetDateTime dataErasureRequestedAt;
    @Column(name = "data_erased_at")
    private OffsetDateTime dataErasedAt;

    @OneToOne(mappedBy = "user", cascade = CascadeType.ALL)
    private SpaManager spaManager;

    // business / loyalty
    @Column(name = "loyalty_points", nullable = false)
    @Builder.Default
    private Integer loyaltyPoints = 0;
    @Column(name = "referral_code", unique = true)
    private String referralCode;
    @Column(name = "referred_by")
    private String referredByCode;

    // soft delete / status
    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = true;
    @Column(name = "deleted_at")
    private OffsetDateTime deletedAt;

    // metadata
    @Column(name = "meta", columnDefinition = "json")
    private String metaJson; // e.g. preferences, third-party ids

    @Version
    private Long version;
}
