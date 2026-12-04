package com.nirvana.application.service;

import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.security.RateLimitService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.*;

/**
 * Lets the real owner of a spa imported from Google Maps take it over. A single-use link goes to
 * the spa's listed phone (by SMS or WhatsApp from the leads screen, or on the page a booking SMS
 * opens). Whoever opens it signs in, agrees to the partner terms and confirms; when their account's
 * verified phone is the one the link was sent to, the spa is theirs at once. Otherwise the claim
 * waits for an admin like any other.
 *
 * <p>Only a SHA-256 hash of each token is stored, and tokens never reach the logs.
 */
@Slf4j
@Service
public class ClaimInviteService {
    static final Duration TTL = Duration.ofDays(14);
    /** Spas one admin request may invite. */
    static final int MAX_BULK = 50;
    /** An admin waits this long before inviting the same spa again. */
    static final Duration ADMIN_RESEND_AFTER = Duration.ofDays(3);
    /** Invites one admin may send per hour. */
    static final int MAX_ADMIN_PER_HOUR = 200;
    /** Links the booking-reply page may mint for one spa per day. */
    static final int MAX_REPLY_LINKS_PER_SPA_PER_DAY = 5;
    /** Requests per minute (the shared rate window) from one IP. */
    static final int MAX_PER_IP = 20;
    /** Claims of one spa per hour, however they were made. */
    static final int MAX_CLAIMS_PER_SPA_PER_HOUR = 5;

    // A claim names the Google listing, and the owner assignment matches on it.
    private static final String CLAIMABLE = ClaimableInventory.UNASSIGNED_IMPORT + " AND s.google_place_id IS NOT NULL"
            + " AND NOT EXISTS (SELECT 1 FROM spa_listing_claim c WHERE c.spa_id=s.id AND c.status IN ('PENDING','APPROVED'))";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcTemplate jdbc;
    private final ListingClaimService claims;
    private final SpaAlertSms sms;
    private final SpaAlertWhatsApp whatsApp;
    private final AuditTrailService audit;
    private final RateLimitService rateLimits;
    private final String frontendUrl;
    Clock clock = Clock.systemUTC();

    public ClaimInviteService(JdbcTemplate jdbc, ListingClaimService claims, SpaAlertSms sms, SpaAlertWhatsApp whatsApp,
                              AuditTrailService audit, RateLimitService rateLimits,
                              @Value("${app.frontend-url:http://localhost:5173}") String frontendUrl) {
        this.jdbc = jdbc;
        this.claims = claims;
        this.sms = sms;
        this.whatsApp = whatsApp;
        this.audit = audit;
        this.rateLimits = rateLimits;
        this.frontendUrl = frontendUrl.replaceAll("/+$", "");
    }

    public record Issued(String token, long inviteId) {}

    public record SendResult(long leadId, Long spaId, String outcome) {}

    /** Whether invites can be sent from the leads screen: a DLT template id for them is configured. */
    public boolean sendingEnabled() {
        return sms.claimInvitesConfigured() && (sms.enabled() || whatsApp.enabled(SpaAlertSms.Kind.CLAIM_INVITE));
    }

    // ---------------------------------------------------------------- issuing

    /** Stores a new invite for a claimable spa and returns its token, which is not kept. */
    Issued issue(long spaId, String phone, String source, String channel, Long createdBy) {
        byte[] raw = new byte[32];
        RANDOM.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        LocalDateTime now = now();
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.update(c -> {
            var ps = c.prepareStatement("""
                    INSERT INTO spa_claim_invite (spa_id,token_hash,phone,source,channel,created_by,created_at,expires_at)
                    VALUES (?,?,?,?,?,?,?,?)""", java.sql.Statement.RETURN_GENERATED_KEYS);
            ps.setLong(1, spaId);
            ps.setString(2, hash(token));
            ps.setString(3, phone);
            ps.setString(4, source);
            ps.setString(5, channel);
            ps.setObject(6, createdBy);
            ps.setObject(7, now);
            ps.setObject(8, now.plus(TTL));
            return ps;
        }, key);
        return new Issued(token, key.getKey().longValue());
    }

    public String link(String token) {
        return frontendUrl + "/owner/claim/invite/" + token;
    }

    /** Texts invites to the listed phone of each lead's spa. Each spa is handled and committed on its own. */
    public List<SendResult> send(List<Long> leadIds, Long adminId) {
        if (!sendingEnabled())
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Claim invites are off. Set SPA_SMS_TEMPLATE_CLAIM_INVITE to the DLT template id to turn them on.");
        if (leadIds == null || leadIds.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose at least one spa.");
        List<Long> ids = leadIds.stream().filter(Objects::nonNull).distinct().toList();
        if (ids.size() > MAX_BULK)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invite at most " + MAX_BULK + " spas at a time.");
        Long sentLastHour = jdbc.queryForObject("SELECT COUNT(*) FROM spa_claim_invite WHERE created_by=? AND source='ADMIN' AND created_at>?",
                Long.class, adminId, now().minusHours(1));
        if (sentLastHour != null && sentLastHour + ids.size() > MAX_ADMIN_PER_HOUR)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "You can send " + MAX_ADMIN_PER_HOUR + " invites an hour. Try again later.");
        List<SendResult> results = new ArrayList<>();
        for (long leadId : ids) results.add(sendOne(leadId, adminId));
        return results;
    }

    private SendResult sendOne(long leadId, Long adminId) {
        var rows = jdbc.queryForList("""
                SELECT s.id, s.name, s.phone, (""" + CLAIMABLE + """
                ) AS claimable FROM spa_lead l JOIN spa s ON s.id=l.spa_id WHERE l.id=?""", leadId);
        if (rows.isEmpty()) return new SendResult(leadId, null, "NOT_ONBOARDED");
        var spa = rows.get(0);
        long spaId = ((Number) spa.get("id")).longValue();
        if (!truthy(spa.get("claimable"))) return new SendResult(leadId, spaId, "NOT_CLAIMABLE");
        var phone = SpaAlertSms.mobile((String) spa.get("phone"));
        if (phone.isEmpty()) return new SendResult(leadId, spaId, "NO_MOBILE");
        Long recent = jdbc.queryForObject("""
                SELECT COUNT(*) FROM spa_claim_invite WHERE spa_id=? AND source='ADMIN' AND created_at>? AND revoked_at IS NULL""",
                Long.class, spaId, now().minus(ADMIN_RESEND_AFTER));
        if (recent != null && recent > 0) return new SendResult(leadId, spaId, "RECENTLY_INVITED");

        boolean viaWhatsApp = whatsApp.enabled(SpaAlertSms.Kind.CLAIM_INVITE);
        Issued invite = issue(spaId, phone.get(), "ADMIN", viaWhatsApp ? "WHATSAPP" : "SMS", adminId);
        String name = shorten((String) spa.get("name"), 40);
        try {
            if (viaWhatsApp) {
                // Template body: {{1}} spa name; its URL button ends ".../owner/claim/invite/{{1}}".
                whatsApp.send(phone.get(), SpaAlertSms.Kind.CLAIM_INVITE, List.of(name), invite.token());
            } else {
                sms.send(phone.get(), SpaAlertSms.Kind.CLAIM_INVITE, "Nirvana: " + name
                        + " takes bookings on Nirvana. Manage your spa free - prices, hours, photos: " + link(invite.token())
                        + " Link valid " + TTL.toDays() + " days.");
            }
        } catch (RuntimeException e) {
            // The link never arrived, so it must not work either.
            jdbc.update("UPDATE spa_claim_invite SET revoked_at=? WHERE id=?", now(), invite.inviteId());
            log.warn("event=claim_invite.delivery_failed spa={} error={}", spaId, e.getClass().getSimpleName());
            return new SendResult(leadId, spaId, "FAILED");
        }
        audit.record(AdminActionType.CREATE, "SPA_CLAIM_INVITE", invite.inviteId(), adminId, null,
                Map.of("spaId", spaId, "channel", viaWhatsApp ? "WHATSAPP" : "SMS"), "Claim invite sent to the spa's listed mobile");
        return new SendResult(leadId, spaId, "SENT");
    }

    /**
     * A link for the spa that a booking SMS was sent to: opening that SMS's page already shows
     * whoever holds the listed phone. Returns null when the spa can't be claimed.
     */
    @Transactional
    public String fromBookingReply(long spaId, String phone, String clientIp) {
        limitIp("claim-invite-mint", clientIp);
        var number = SpaAlertSms.mobile(phone);
        if (number.isEmpty() || !claimable(spaId)) return null;
        Long today = jdbc.queryForObject("SELECT COUNT(*) FROM spa_claim_invite WHERE spa_id=? AND source='BOOKING_REPLY' AND created_at>?",
                Long.class, spaId, now().minusDays(1));
        if (today != null && today >= MAX_REPLY_LINKS_PER_SPA_PER_DAY)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many links today. Use the last link we gave you, or try tomorrow.");
        return "/owner/claim/invite/" + issue(spaId, number.get(), "BOOKING_REPLY", "LINK", null).token();
    }

    public boolean claimable(long spaId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM spa s WHERE s.id=? AND " + CLAIMABLE + ")",
                Boolean.class, spaId));
    }

    // ---------------------------------------------------------------- landing page

    public record View(String status, String spaName, String city, String address, String maskedPhone, String invitedPhone,
                       String termsVersion, String declaration, Boolean accountPhoneMatches) {}

    /** What the landing page shows. {@code userId} is null for a visitor who hasn't signed in yet. */
    @Transactional(readOnly = true)
    public View view(String token, Long userId, String clientIp) {
        limitIp("claim-invite", clientIp);
        var invite = find(token, false);
        long spaId = ((Number) invite.get("spa_id")).longValue();
        var spa = jdbc.queryForMap("SELECT name, city, address_line1 FROM spa WHERE id=?", spaId);
        String status = state(invite, spaId);
        String phone = (String) invite.get("phone");
        boolean open = "VALID".equals(status);
        return new View(status, (String) spa.get("name"), (String) spa.get("city"), open ? (String) spa.get("address_line1") : null,
                ListingClaimPhoneService.mask(phone), open ? phone : null,
                ListingClaimService.TERMS_VERSION, ListingClaimService.DECLARATION,
                userId == null || !open ? null : phoneMatches(userId, phone));
    }

    // ---------------------------------------------------------------- accepting

    public record Accepted(long claimId, long spaId, String spaName, String status, String reason) {}

    /**
     * Records the signed-in user's claim through the invite. Approves it at once when the invite is
     * good and the account's verified phone is the invited one; otherwise it waits for review.
     */
    @Transactional
    public Accepted accept(String token, Long userId, String ownerName, String termsVersion, String clientIp, String userAgent) {
        limitIp("claim-invite", clientIp);
        if (!ListingClaimService.TERMS_VERSION.equals(termsVersion))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The partner terms have changed. Reload the page and review them again.");
        var invite = find(token, true);
        long inviteId = ((Number) invite.get("id")).longValue();
        long spaId = ((Number) invite.get("spa_id")).longValue();
        Long recentClaims = jdbc.queryForObject("SELECT COUNT(*) FROM spa_listing_claim WHERE spa_id=? AND consented_at>?",
                Long.class, spaId, now().minusHours(1));
        if (recentClaims != null && recentClaims >= MAX_CLAIMS_PER_SPA_PER_HOUR)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many claims for this spa. Please try again later.");
        jdbc.queryForList("SELECT id FROM spa WHERE id=? FOR UPDATE", Long.class, spaId);
        String status = state(invite, spaId);
        switch (status) {
            case "USED" -> throw new ResponseStatusException(HttpStatus.GONE, "This invite has already been used.");
            case "EXPIRED" -> throw new ResponseStatusException(HttpStatus.GONE, "This invite has expired. Ask Nirvana partner support for a new one.");
            case "REVOKED" -> throw new ResponseStatusException(HttpStatus.GONE, "This invite was withdrawn. Ask Nirvana partner support for a new one.");
            case "UNAVAILABLE" -> throw ListingClaimService.alreadyListed();
            default -> { }
        }
        claims.checkPendingLimit(userId);
        var spa = jdbc.queryForMap("""
                SELECT name, phone, email, website_url, address_line1, city, state, postal_code, google_place_id
                FROM spa WHERE id=?""", spaId);
        var profile = new org.json.JSONObject();
        profile.put("ownerName", ownerName.strip());
        profile.put("name", spa.get("name"));
        profile.put("phone", spa.get("phone"));
        profile.put("email", spa.get("email"));
        profile.put("websiteUrl", spa.get("website_url"));
        profile.put("addressLine", spa.get("address_line1"));
        profile.put("city", spa.get("city"));
        profile.put("state", spa.get("state"));
        profile.put("postalCode", spa.get("postal_code"));
        profile.put("viaInvite", inviteId);
        // The link went only to the listed phone, so holding it is the same proof an SMS code gives.
        long claimId = claims.insertClaim(spaId, userId, (String) spa.get("google_place_id"), now(), "invite:" + inviteId,
                clientIp, userAgent, profile.toString());
        jdbc.update("UPDATE spa_claim_invite SET used_at=?, used_by=?, claim_id=? WHERE id=?", now(), userId, claimId, inviteId);

        String reason = autoApproveBlocker(userId, (String) invite.get("phone"));
        if (reason != null) return new Accepted(claimId, spaId, (String) spa.get("name"), "PENDING", reason);
        promoteToOwner(userId);
        claims.approveFromInvite(claimId, "Approved automatically: claim invite " + inviteId
                + " used by the account whose verified mobile it was sent to.");
        audit.record(AdminActionType.STATUS_CHANGE, "SPA_LISTING_CLAIM", claimId, userId,
                Map.of("spaId", spaId, "status", "PENDING"),
                Map.of("spaId", spaId, "status", "APPROVED", "via", "CLAIM_INVITE", "inviteId", inviteId),
                "Imported spa claimed with a valid invite by the account holding the invited mobile");
        return new Accepted(claimId, spaId, (String) spa.get("name"), "APPROVED", null);
    }

    /** Why the claim can't be approved straight away, or null when it can. */
    private String autoApproveBlocker(Long userId, String invitedPhone) {
        var rows = jdbc.queryForList("""
                SELECT u.phone, u.phone_verified, u.active, u.is_active, u.deleted_at, r.role_type
                FROM app_user u LEFT JOIN role r ON r.id=u.role_id WHERE u.id=?""", userId);
        if (rows.isEmpty()) return "ACCOUNT";
        var u = rows.get(0);
        if (!truthy(u.get("active")) || !truthy(u.get("is_active")) || u.get("deleted_at") != null) return "ACCOUNT";
        String role = (String) u.get("role_type");
        // Platform staff accounts never become spa owners by themselves.
        if (!"CUSTOMER".equals(role) && !"Spa_MANAGER".equals(role)) return "ACCOUNT";
        if (!truthy(u.get("phone_verified")) || !samePhone((String) u.get("phone"), invitedPhone)) return "PHONE_MISMATCH";
        return null;
    }

    private boolean phoneMatches(Long userId, String invitedPhone) {
        var rows = jdbc.queryForList("SELECT phone, phone_verified FROM app_user WHERE id=?", userId);
        return !rows.isEmpty() && truthy(rows.get(0).get("phone_verified")) && samePhone((String) rows.get(0).get("phone"), invitedPhone);
    }

    /** A customer account becomes a spa owner account; it keeps everything it could do before. */
    private void promoteToOwner(Long userId) {
        jdbc.update("""
                UPDATE app_user SET role_id=(SELECT id FROM role WHERE role_type='Spa_MANAGER')
                WHERE id=? AND role_id=(SELECT id FROM role WHERE role_type='CUSTOMER')""", userId);
        jdbc.update("""
                INSERT INTO user_roles (user_id, role) SELECT ?, 'ROLE_SPA_OWNER' FROM DUAL
                WHERE NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id=? AND role='ROLE_SPA_OWNER')""", userId, userId);
    }

    // ---------------------------------------------------------------- helpers

    private Map<String, Object> find(String token, boolean lock) {
        if (token == null || !token.matches("[A-Za-z0-9_-]{43}")) throw notFound();
        String hashed = hash(token);
        var rows = jdbc.queryForList("SELECT * FROM spa_claim_invite WHERE token_hash=?" + (lock ? " FOR UPDATE" : ""), hashed);
        // The index finds the row; the stored hash is still compared in constant time.
        if (rows.isEmpty() || !MessageDigest.isEqual(hashed.getBytes(StandardCharsets.US_ASCII),
                String.valueOf(rows.get(0).get("token_hash")).getBytes(StandardCharsets.US_ASCII))) throw notFound();
        return rows.get(0);
    }

    private String state(Map<String, Object> invite, long spaId) {
        if (invite.get("used_at") != null) return "USED";
        if (invite.get("revoked_at") != null) return "REVOKED";
        if (!time(invite.get("expires_at")).isAfter(now())) return "EXPIRED";
        return claimable(spaId) ? "VALID" : "UNAVAILABLE";
    }

    private void limitIp(String what, String clientIp) {
        if (!rateLimits.isAllowedSensitive(what + ":ip:" + clientIp, MAX_PER_IP))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many requests. Please wait a minute and try again.");
    }

    static boolean samePhone(String a, String b) {
        if (a == null || b == null) return false;
        var ma = SpaAlertSms.mobile(a);
        var mb = SpaAlertSms.mobile(b);
        if (ma.isPresent() && mb.isPresent()) return ma.get().equals(mb.get());
        String da = a.replaceAll("\\D", ""), db = b.replaceAll("\\D", "");
        return da.length() >= 8 && da.equals(db);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock.withZone(ZoneOffset.UTC));
    }

    private static LocalDateTime time(Object value) {
        return value instanceof java.sql.Timestamp t ? t.toLocalDateTime() : (LocalDateTime) value;
    }

    private static boolean truthy(Object value) {
        return Boolean.TRUE.equals(value) || (value instanceof Number n && n.intValue() != 0);
    }

    private static String shorten(String value, int max) {
        String v = value == null ? "your spa" : value.strip();
        return v.length() > max ? v.substring(0, max) : v;
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "This invite link isn't valid. Use the latest link Nirvana sent you.");
    }
}
