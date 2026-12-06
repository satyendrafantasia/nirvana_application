package com.nirvana.application.auth.controller;

import com.nirvana.application.auth.service.FirebaseEmailLinks;
import com.nirvana.application.config.SmsProperties;
import com.nirvana.application.model.*;
import com.nirvana.application.model.enums.RoleType;
import com.nirvana.application.otp.FirebasePhoneTokens;
import com.nirvana.application.otp.sender.SmsSender;
import com.nirvana.application.repository.RefreshTokenRepository;
import com.nirvana.application.security.*;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.*;

@RestController
@RequestMapping("/api/me/account/contacts")
@RequiredArgsConstructor
@Transactional
public class CustomerContactController {
    public enum Channel { EMAIL, PHONE }
    public record Start(@NotNull Channel channel, @Email @Size(max=254) String email,
                        @Pattern(regexp="\\+[1-9][0-9]{7,14}") String phone) {}
    public record Challenge(String requestId) {}
    public record Proof(@Size(max=2048) String code, @Size(max=8192) String firebaseIdToken,
                        @Email @Size(max=254) String email) {}
    public record Google(@Size(max=8192) String idToken) {}
    private record Pending(Channel channel, String target, String original, String hash) {}
    private static final SecureRandom RANDOM = new SecureRandom();
    private final EntityManager em;
    private final JdbcTemplate db;
    private final RefreshTokenRepository sessions;
    private final FirebasePhoneTokens firebase;
    private final FirebaseEmailLinks links;
    private final SmsProperties sms;
    private final SmsSender sender;
    private final PasswordEncoder encoder;
    private final SharedRateWindow limits;

    @PostMapping
    public Challenge start(@Valid @RequestBody Start input) {
        User user = customer();
        var session = session(user);
        requireRecent(session);
        String target = input.channel() == Channel.EMAIL ? input.email() : input.phone();
        if (target == null || target.isBlank()) throw invalid();
        target = target.toLowerCase(Locale.ROOT);
        limit("start:" + user.getId(), 6);
        limit("destination:" + target, 6);
        available(user, target);
        String request = UUID.randomUUID().toString();
        String code = null;
        if (input.channel() == Channel.PHONE) {
            if (!sms.phoneCodesAvailable()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Phone verification is currently unavailable.");
            if (!sms.isFirebase()) code = String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000));
        }
        db.update("""
            INSERT INTO customer_contact_change
              (user_id, request_id, session_family, channel, destination, original_contact, sms_hash, expires_at)
            VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP(6) + INTERVAL 10 MINUTE)
            ON DUPLICATE KEY UPDATE request_id=VALUES(request_id), session_family=VALUES(session_family),
              channel=VALUES(channel), destination=VALUES(destination), original_contact=VALUES(original_contact),
              sms_hash=VALUES(sms_hash), expires_at=VALUES(expires_at)
            """, user.getId(), request, session.getSessionFamily(), input.channel().name(), target,
                contact(user, input.channel()), code == null ? null : encoder.encode(code));
        if (code != null) sender.sendOtpSms(target, "Your Nirvana code to change your contact number is " + code + ". It expires in 10 minutes.");
        return new Challenge(request);
    }

    @PostMapping("/{requestId}/verify")
    public void verify(@PathVariable UUID requestId, @Valid @RequestBody Proof proof) {
        var user = customer();
        var session = session(user);
        var change = db.query("""
            SELECT channel,destination,original_contact,sms_hash FROM customer_contact_change
            WHERE user_id=? AND request_id=? AND session_family=? AND expires_at>UTC_TIMESTAMP(6) FOR UPDATE
            """, (rs,i) -> new Pending(Channel.valueOf(rs.getString(1)),rs.getString(2),rs.getString(3),rs.getString(4)),
                user.getId(),requestId.toString(),session.getSessionFamily()).stream().findFirst().orElseThrow(CustomerContactController::invalid);
        if (!Objects.equals(change.original(), contact(user, change.channel()))) throw invalid();
        limit("verify:" + requestId, 5);
        if (change.channel() == Channel.EMAIL) {
            if (!change.target().equalsIgnoreCase(proof.email()) || proof.code() == null ||
                    !change.target().equalsIgnoreCase(links.redeem(change.target(),proof.code()))) throw invalid();
        } else if (change.hash() != null) {
            if (proof.code() == null || !proof.code().matches("[0-9]{6}") || !encoder.matches(proof.code(),change.hash())) throw invalid();
        } else if (proof.firebaseIdToken() == null || !change.target().equals(firebase.verifiedPhone(proof.firebaseIdToken()))) {
            throw invalid();
        }
        apply(user, change.channel(), change.target(), session);
    }

    @PostMapping("/google")
    public void google(@Valid @RequestBody Google proof) {
        var user = customer();
        var session = session(user);
        limit("google:" + user.getId(), 8);
        String email;
        if (proof.idToken() == null) {
            requireRecent(session);
            email = session.getAuthenticatedGoogleEmail();
            if (email == null || db.queryForObject("SELECT COUNT(*) FROM customer_google_identity WHERE user_id=? AND google_email=?",
                    Integer.class, user.getId(), email) != 1) throw reauthenticate();
        } else {
            var identity = firebase.verifiedGoogle(proof.idToken());
            if (db.queryForObject("SELECT COUNT(*) FROM customer_google_identity WHERE user_id=? AND project_id=? AND firebase_uid=? AND google_email=?",
                    Integer.class,user.getId(),identity.project(),identity.uid(),identity.email()) != 1)
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Choose the Google account already connected to your profile.");
            email = identity.email();
        }
        apply(user, Channel.EMAIL, email, session);
    }

    private void apply(User user, Channel channel, String target, RefreshToken session) {
        available(user, target);
        var previous = contact(user, channel);
        if (channel == Channel.EMAIL) {
            user.setEmail(target);
            user.setEmailVerified(true);
            if (!target.equalsIgnoreCase(previous)) user.setMarketingOptIn(false);
        } else {
            user.setPhone(target);
            user.setPhoneVerified(true);
            if (!target.equals(previous)) user.setWhatsappUpdatesAt(null);
        }
        if (previous != null && (previous.equalsIgnoreCase(user.getUsername()) ||
                (channel == Channel.PHONE && user.getUsername() != null && previous.equals(UserDetailsServiceImpl.mobile(user.getUsername())))))
            user.setUsername(target);
        try {
            em.flush();
        } catch (jakarta.persistence.PersistenceException | DataIntegrityViolationException ex) {
            if (ex instanceof DataIntegrityViolationException || ex.getCause() instanceof org.hibernate.exception.ConstraintViolationException)
                throw conflict();
            throw ex;
        }
        if (previous != null && !target.equalsIgnoreCase(previous)) {
            db.update("""
                UPDATE otp_verification SET expires_at=UTC_TIMESTAMP(6),login_consumed=1,password_reset_consumed=1
                WHERE user_id=? AND purpose IN ('LOGIN','PASSWORD_RESET') AND (email=? OR phone_number=?)
                """,user.getId(),previous,previous);
        }
        db.update("DELETE FROM customer_contact_change WHERE user_id=?",user.getId());
        db.update("UPDATE refresh_token SET revoked_at=UTC_TIMESTAMP(6) WHERE user_id=? AND session_family<>? AND revoked_at IS NULL",
                user.getId(),session.getSessionFamily());
    }

    private void available(User user, String value) {
        if (db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM app_user WHERE id<>? AND (email=? OR phone=? OR username=?))
                OR EXISTS(SELECT 1 FROM customer_google_identity WHERE user_id<>? AND google_email=?)
            """, Integer.class,user.getId(),value,value,value,user.getId(),value) != 0) throw conflict();
    }
    private User customer() {
        var user = em.find(User.class, SecurityUtils.getCurrentUserId(), LockModeType.PESSIMISTIC_WRITE);
        if (user == null || !user.isActive() || !Boolean.TRUE.equals(user.getIsActive()) || user.getDeletedAt()!=null ||
                user.getDataErasureRequestedAt()!=null || user.getDataErasedAt()!=null || user.getRole().getRoleType()!=RoleType.CUSTOMER ||
                SessionAssurance.requiresMfa(user))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Contact support to update this account’s sign-in details.");
        return user;
    }
    private RefreshToken session(User user) {
        var principal = (UserPrincipal) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        return sessions.findByUser_IdAndSessionFamilyAndRevokedAtIsNullAndExpiresAtAfter(user.getId(),
                principal.getSessionFamily(), OffsetDateTime.now()).filter(s -> s.getSessionFamily()!=null)
                .orElseThrow(CustomerContactController::reauthenticate);
    }
    private void limit(String key, int count) {
        if (!limits.consume("customer-contact:" + key, count, 600))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Too many verification attempts. Try again in 10 minutes.");
    }
    private static String contact(User u, Channel c) { return c == Channel.EMAIL ? u.getEmail() : u.getPhone(); }
    private static void requireRecent(RefreshToken s) {
        if (s.getAuthenticatedAt()==null || s.getAuthenticatedAt().isBefore(OffsetDateTime.now().minusMinutes(10))) throw reauthenticate();
    }
    private static ResponseStatusException reauthenticate() {
        return new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED,"Sign in again to verify this change.");
    }
    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST,"Verification failed. Check your details or request a new link or code in the same browser.");
    }
    private static ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT,"This contact is already in use. Choose another or contact support.");
    }
}
