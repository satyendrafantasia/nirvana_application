package com.nirvana.application.model;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.OffsetDateTime;

@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Entity
@Table(name = "refresh_token", indexes = {
        @Index(name = "idx_refresh_token_token", columnList = "token", unique = true),
        @Index(name = "idx_refresh_token_user", columnList = "user_id")
})
public class RefreshToken {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    private User user;

    @Column(nullable = false, unique = true, length = 512)
    private String token;

    @Column(name = "device_fingerprint", length = 128)
    private String deviceFingerprint;

    @Column(name = "user_agent", length = 1024)
    private String userAgent;

    @Column(name = "ip_address", length = 64)
    private String ipAddress;

    @Column(name = "expires_at", nullable = false)
    private OffsetDateTime expiresAt;

    @Column(name = "revoked_at")
    private OffsetDateTime revokedAt;

    @Column(name = "replaced_by_token", length = 512)
    private String replacedByToken;

    @Column(name = "session_family", length = 36)
    private String sessionFamily;

    private OffsetDateTime authenticatedAt;
    private String authenticatedGoogleEmail;
    private String verifiedLinkEmail;
    private OffsetDateTime linkVerifiedAt;

    public void recordEmailLink(String email, OffsetDateTime verifiedAt) {
        verifiedLinkEmail = email;
        linkVerifiedAt = verifiedAt;
    }

    public boolean recentlyVerified(String email) {
        return email != null && email.equalsIgnoreCase(verifiedLinkEmail) && linkVerifiedAt != null
                && linkVerifiedAt.isAfter(OffsetDateTime.now().minusMinutes(10));
    }

    @Column(name = "mfa_verified", nullable = false)
    private boolean mfaVerified;

    @Column(name = "created_at", nullable = false)
    private OffsetDateTime createdAt;
}
