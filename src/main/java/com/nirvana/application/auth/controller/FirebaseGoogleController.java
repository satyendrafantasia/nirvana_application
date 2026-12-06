package com.nirvana.application.auth.controller;

import com.nirvana.application.auth.service.OtpAuthService;
import com.nirvana.application.auth.service.FirebaseEmailLinks;
import com.nirvana.application.model.RefreshToken;
import com.nirvana.application.repository.RefreshTokenRepository;
import com.nirvana.application.security.UserPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
import java.time.OffsetDateTime;
import java.util.Optional;
import com.nirvana.application.model.User;
import com.nirvana.application.model.dto.AuthResponse;
import com.nirvana.application.model.enums.RoleType;
import com.nirvana.application.otp.FirebasePhoneTokens;
import com.nirvana.application.otp.FirebasePhoneTokens.GoogleIdentity;
import com.nirvana.application.repository.UserRepository;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.service.impl.AuthServiceImpl;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequiredArgsConstructor
public class FirebaseGoogleController {
    private final FirebasePhoneTokens tokens;
    private final UserRepository users;
    private final JdbcTemplate jdbc;
    private final AuthServiceImpl auth;
    private final OtpAuthService otp;
    private final FirebaseEmailLinks emailLinks;
    private final RefreshTokenRepository sessions;

    public record SignIn(@NotBlank @Size(max=8192) String idToken, boolean createCustomer) {}
    public record Connect(@NotBlank @Size(max=8192) String idToken, @Size(max=128) String loginToken) {}
    public record Status(boolean customer, String email, boolean recentEmailLink) {}

    @PostMapping("/api/auth/firebase/google")
    @Transactional
    public AuthResponse signIn(@Valid @RequestBody SignIn request) {
        var identity = tokens.verifiedGoogle(request.idToken());
        var linked = jdbc.queryForList("SELECT user_id FROM customer_google_identity WHERE project_id=? AND firebase_uid=?",
                Long.class, identity.project(), identity.uid());
        if (!linked.isEmpty()) return googleSession(customer(linked.get(0)), identity);
        if (!request.createCustomer() || users.existsByEmail(identity.email()) || users.existsByUsername(identity.email()))
            throw conflict("Sign in with your existing method and choose Connect Google in My Account. New customers can choose Create an account.");
        User user = auth.createGoogleCustomer(identity.email());
        saveLink(user.getId(), identity);
        return googleSession(user, identity);
    }

    private AuthResponse googleSession(User user, GoogleIdentity identity) {
        var result = auth.finishSignIn(user);
        if (result.getRefreshToken() != null)
            sessions.findByTokenAndRevokedAtIsNull(result.getRefreshToken()).orElseThrow()
                    .setAuthenticatedGoogleEmail(identity.email());
        return result;
    }

    @GetMapping("/api/me/account/google")
    @Transactional
    public Status status() {
        long id = SecurityUtils.getCurrentUserId();
        var user = users.findById(id).orElseThrow();
        var email = jdbc.queryForList("SELECT google_email FROM customer_google_identity WHERE user_id=?", String.class, id);
        boolean customer = user.getRole().getRoleType() == RoleType.CUSTOMER;
        boolean recent = customer && email.isEmpty() && Boolean.TRUE.equals(user.getEmailVerified())
                && currentSession(id).filter(s -> s.recentlyVerified(user.getEmail())).isPresent();
        return new Status(customer, email.stream().findFirst().orElse(null), recent);
    }

    @PostMapping("/api/me/account/google/verify-email")
    @Transactional
    public void verifyEmail(@Valid @RequestBody FirebaseEmailLinkController.Proof proof) {
        var user = customer(SecurityUtils.getCurrentUserId());
        if (!Boolean.TRUE.equals(user.getEmailVerified()) || !proof.email().equalsIgnoreCase(user.getEmail()))
            throw conflict("Open this link in the browser signed in to the account that requested it.");
        var email = emailLinks.redeem(user.getEmail(), proof.code());
        currentSession(user.getId()).orElseThrow(() -> conflict("Sign in again and request a fresh email link."))
                .recordEmailLink(email, OffsetDateTime.now());
    }

    private Optional<RefreshToken> currentSession(long id) {
        var principal = (UserPrincipal) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        if (principal.getSessionFamily() == null) return Optional.empty();
        return sessions.findByUser_IdAndSessionFamilyAndRevokedAtIsNullAndExpiresAtAfter(
                id, principal.getSessionFamily(), OffsetDateTime.now());
    }

    @PostMapping("/api/me/account/google")
    @Transactional
    public Status connect(@Valid @RequestBody Connect request) {
        long id = SecurityUtils.getCurrentUserId();
        var user = customer(id);
        var identity = tokens.verifiedGoogle(request.idToken());
        if (request.loginToken() == null || request.loginToken().isBlank()) {
            var session = currentSession(id).filter(s -> Boolean.TRUE.equals(user.getEmailVerified())
                    && s.recentlyVerified(user.getEmail())).orElseThrow(() ->
                    new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED, "Request a fresh verification link to connect Google."));
            session.recordEmailLink(null, null);
        } else if (!otp.consumeLoginProof(request.loginToken()).getId().equals(id)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Verify the contact on your current account.");
        }
        saveLink(id, identity);
        return new Status(true, identity.email(), false);
    }

    private User customer(long id) {
        User user = users.findById(id).orElseThrow();
        if (user.getRole().getRoleType() != RoleType.CUSTOMER || !user.isActive()
                || !Boolean.TRUE.equals(user.getIsActive()) || user.getDeletedAt() != null)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Google sign-in requires an active customer account.");
        return user;
    }

    private void saveLink(long userId, GoogleIdentity identity) {
        try {
            jdbc.update("INSERT INTO customer_google_identity (user_id,project_id,firebase_uid,google_email) VALUES (?,?,?,?)",
                    userId, identity.project(), identity.uid(), identity.email());
        } catch (DuplicateKeyException e) {
            throw conflict("This Google identity or Nirvana account is already connected.");
        }
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }
}
