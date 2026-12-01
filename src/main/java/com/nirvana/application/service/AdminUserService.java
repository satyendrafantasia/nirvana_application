package com.nirvana.application.service;

import com.nirvana.application.model.User;
import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.model.enums.RoleType;
import com.nirvana.application.repository.RoleRepository;
import com.nirvana.application.repository.UserRepository;
import com.nirvana.application.security.RefreshTokenService;
import com.nirvana.application.security.SecurityUtils;
import com.nirvana.application.security.UserDetailsServiceImpl;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import jakarta.persistence.criteria.Predicate;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * What a platform admin can do to an account: find it, correct its email or phone, change its roles,
 * turn it off or on, set a new password and end its sessions. Every change is written to the admin
 * action log. An admin can't lock themself out, and the last active admin can't be removed.
 */
@Service
@RequiredArgsConstructor
public class AdminUserService {

    public static final Set<String> ADMIN_ROLES = Set.of("ROLE_ADMIN", "ROLE_PLATFORM_ADMIN");
    /** Roles an admin may hand out. ROLE_SPA_STAFF is normally given by a spa owner from the front desk. */
    public static final List<String> ASSIGNABLE_ROLES = List.of(
            "ROLE_USER", "ROLE_SPA_OWNER", "ROLE_SPA_MANAGER", "ROLE_SPA_STAFF",
            "ROLE_SUPPORT", "ROLE_FINANCE", "ROLE_ADMIN", "ROLE_PLATFORM_ADMIN");
    static final int MIN_PASSWORD = 12;

    private final UserRepository users;
    private final RoleRepository roles;
    private final PasswordEncoder passwords;
    private final RefreshTokenService sessions;
    private final AuditTrailService audit;
    private final NamedParameterJdbcTemplate db;

    public record AdminUserView(Long id, String username, String name, String email, Boolean emailVerified,
                                String phone, Boolean phoneVerified, List<String> roles, boolean active,
                                boolean mfaRequired, OffsetDateTime lastLoginAt, OffsetDateTime createdAt,
                                boolean erased) {}

    /** How the users list can be ordered. The key is what the API takes; the value is the entity field. */
    public static final Map<String, String> SORTS = Map.of(
            "createdAt", "createdAt", "lastLoginAt", "lastLoginAt", "name", "name", "email", "email", "id", "id");
    public static final List<String> STATUSES = List.of("active", "suspended", "erased");
    /** Sign-up date filters are whole days in India time, both ends included. */
    static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Kolkata");

    /** What the users list can be narrowed to. */
    public record Filter(String query, String role, String status, LocalDate joinedFrom, LocalDate joinedTo) {}

    @Transactional(readOnly = true)
    public Page<AdminUserView> search(Filter filter, String sort, Sort.Direction direction, int page, int size) {
        String field = SORTS.get(sort == null || sort.isBlank() ? "createdAt" : sort.strip());
        if (field == null) bad("Sort by one of " + new TreeSet<>(SORTS.keySet()) + ".");
        if (filter.joinedFrom() != null && filter.joinedTo() != null && filter.joinedFrom().isAfter(filter.joinedTo()))
            bad("The sign-up 'from' date must be on or before the 'to' date.");
        Sort.Direction dir = direction == null ? Sort.Direction.DESC : direction;
        // Ties (same sign-up instant, same name, no sign-in yet) are broken by id so pages never repeat or skip a row.
        Sort order = field.equals("id") ? Sort.by(dir, "id")
                : Sort.by(new Sort.Order(dir, field), new Sort.Order(dir, "id"));
        return users.findAll(matching(filter), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), order))
                .map(AdminUserService::view);
    }

    static Specification<User> matching(Filter f) {
        String q = f.query() == null ? "" : f.query().strip();
        String text = q.isEmpty() ? null
                : "%" + q.toLowerCase(Locale.ROOT).replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
        String digits = q.replaceAll("\\D", "");
        // Phones are stored as +91XXXXXXXXXX: match on the digits typed, ignoring spaces and the +.
        String phone = digits.length() >= 4 ? "%" + digits.substring(digits.length() >= 10 ? digits.length() - 10 : 0) + "%" : null;
        Long exactId = q.matches("\\d{1,18}") ? Long.parseLong(q) : null;
        String role = f.role() == null || f.role().isBlank() ? null : roleName(f.role());
        if (role != null && !ASSIGNABLE_ROLES.contains(role)) bad("Unknown role: " + f.role());
        String status = f.status() == null || f.status().isBlank() ? null : f.status().strip().toLowerCase(Locale.ROOT);
        if (status != null && !STATUSES.contains(status)) bad("Status must be one of " + STATUSES + ".");
        return (root, cq, cb) -> {
            List<Predicate> where = new ArrayList<>();
            if (text != null) {
                List<Predicate> any = new ArrayList<>();
                for (String col : List.of("email", "username", "name", "displayName", "lastName"))
                    any.add(cb.like(cb.lower(root.get(col)), text, '!'));
                if (phone != null) any.add(cb.like(root.get("phone"), phone));
                if (exactId != null) any.add(cb.equal(root.get("id"), exactId));
                where.add(cb.or(any.toArray(Predicate[]::new)));
            }
            if (role != null) where.add(cb.isMember(role, root.<java.util.Collection<String>>get("roles")));
            if ("active".equals(status))
                where.add(cb.and(cb.isTrue(root.get("isActive")), cb.isNull(root.get("dataErasedAt"))));
            else if ("suspended".equals(status))
                where.add(cb.and(cb.isFalse(root.get("isActive")), cb.isNull(root.get("dataErasedAt"))));
            else if ("erased".equals(status))
                where.add(cb.isNotNull(root.get("dataErasedAt")));
            if (f.joinedFrom() != null)
                where.add(cb.greaterThanOrEqualTo(root.get("createdAt"),
                        f.joinedFrom().atStartOfDay(BUSINESS_ZONE).toOffsetDateTime()));
            if (f.joinedTo() != null)
                where.add(cb.lessThan(root.get("createdAt"),
                        f.joinedTo().plusDays(1).atStartOfDay(BUSINESS_ZONE).toOffsetDateTime()));
            return cb.and(where.toArray(Predicate[]::new));
        };
    }

    /** A spa the person runs: as its owner/manager, or on its front desk. */
    public record UserSpa(Long id, String name, String city, boolean active, String relation) {}

    /** A package the person bought: a platform package or one spa's membership plan. */
    public record UserPackage(Long id, String kind, String name, String spaName, String status, String paymentStatus,
                              Integer remainingSessions, Integer totalSessions, OffsetDateTime purchasedAt,
                              OffsetDateTime expiresAt) {}

    /** One online payment for one of the person's bookings. Card and bank details are left out. */
    public record UserPayment(Long id, Long bookingId, String bookingReference, String status, int amountCents,
                              int refundedCents, String currency, String method, OffsetDateTime createdAt) {}

    /** What the person holds beyond the profile: signed-in devices, spas, packages and payments. */
    public record UserActivity(int activeSessions, OffsetDateTime sessionsEndedAt, List<UserSpa> spas,
                               List<UserPackage> packages, List<UserPayment> payments) {}

    /** One admin change to the account. Before and after are the stored JSON, already redacted. */
    public record UserAuditEntry(Long id, OffsetDateTime at, String action, String type, Long actorId, String actor,
                                 String reason, String before, String after) {}

    @Transactional(readOnly = true)
    public UserActivity activity(Long id) {
        User user = load(id);
        var args = new MapSqlParameterSource("u", id);
        Integer live = db.queryForObject("""
                SELECT COUNT(*) FROM refresh_token
                 WHERE user_id = :u AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(6)""", args, Integer.class);
        List<UserSpa> spas = db.query("""
                SELECT s.id, s.name, s.city, s.is_active AS active, 'OWNER' AS relation
                  FROM spa s JOIN spa_manager m ON m.id = s.spa_manager_id WHERE m.user_id = :u
                UNION ALL
                SELECT s.id, s.name, s.city, s.is_active, 'FRONT_DESK'
                  FROM spa s JOIN spa_desk_staff d ON d.spa_id = s.id WHERE d.user_id = :u
                ORDER BY 2 LIMIT 100""", args, (rs, n) -> new UserSpa(rs.getLong("id"), rs.getString("name"),
                rs.getString("city"), rs.getBoolean("active"), rs.getString("relation")));
        List<UserPackage> packages = db.query("""
                SELECT * FROM (
                  SELECT s.id, 'PLATFORM' AS kind, p.package_type AS name, NULL AS spaName, s.status,
                         s.payment_status AS paymentStatus, s.remaining_sessions AS remaining, p.session_count AS total,
                         s.purchase_date AS purchased, s.expiry_date AS expires
                    FROM user_package_subscription s JOIN packages p ON p.id = s.package_id WHERE s.user_id = :u
                  UNION ALL
                  SELECT s.id, 'SPA', COALESCE(NULLIF(TRIM(sp.title), ''), s.level), spa.name, s.status, s.payment_status,
                         s.remaining_sessions, s.total_sessions, s.purchase_date, s.expiry_date
                    FROM user_spa_package_subscription s JOIN spa_packages sp ON sp.id = s.spa_package_id
                    JOIN spa ON spa.id = s.spa_id WHERE s.user_id = :u
                ) x ORDER BY purchased DESC LIMIT 50""", args, (rs, n) -> new UserPackage(rs.getLong("id"),
                rs.getString("kind"), rs.getString("name"), rs.getString("spaName"), rs.getString("status"),
                rs.getString("paymentStatus"), rs.getObject("remaining", Integer.class), rs.getObject("total", Integer.class),
                at(rs.getTimestamp("purchased")), at(rs.getTimestamp("expires"))));
        List<UserPayment> payments = db.query("""
                SELECT p.id, b.id AS bookingId, b.booking_reference AS reference, p.payment_status AS status,
                       p.amount_cents AS amount, COALESCE(p.refunded_cents, 0) AS refunded, p.currency,
                       p.payment_method AS method, p.created_at AS createdAt
                  FROM payment p JOIN booking b ON b.id = p.booking_id
                 WHERE b.user_id = :u ORDER BY p.id DESC LIMIT 50""", args, (rs, n) -> new UserPayment(rs.getLong("id"),
                rs.getLong("bookingId"), rs.getString("reference"), rs.getString("status"), rs.getInt("amount"),
                rs.getInt("refunded"), rs.getString("currency"), rs.getString("method"), at(rs.getTimestamp("createdAt"))));
        return new UserActivity(live == null ? 0 : live, user.getCredentialsChangedAt(), spas, packages, payments);
    }

    /** Every admin change to this account, newest first, so whoever looks next can see who did what and why. */
    @Transactional(readOnly = true)
    public List<UserAuditEntry> history(Long id) {
        load(id);
        return db.query("""
                SELECT h.id, h.created_at, h.action_type, h.actor_user_id,
                       COALESCE(NULLIF(TRIM(a.name), ''), a.username) AS actor, h.reason, h.before_state, h.after_state,
                       JSON_UNQUOTE(JSON_EXTRACT(h.after_state, '$.action')) AS action
                  FROM admin_action_log h LEFT JOIN app_user a ON a.id = h.actor_user_id
                 WHERE h.entity_type = 'USER' AND h.entity_id = :u ORDER BY h.id DESC LIMIT 100""",
                new MapSqlParameterSource("u", id), (rs, n) -> new UserAuditEntry(rs.getLong("id"),
                        at(rs.getTimestamp("created_at")), rs.getString("action"), rs.getString("action_type"),
                        rs.getObject("actor_user_id", Long.class), rs.getString("actor"), rs.getString("reason"),
                        rs.getString("before_state"), rs.getString("after_state")));
    }

    private static OffsetDateTime at(java.sql.Timestamp ts) {
        return ts == null ? null : ts.toInstant().atOffset(ZoneOffset.UTC);
    }

    private static String roleName(String r) {
        String role = r.strip().toUpperCase(Locale.ROOT);
        return role.startsWith("ROLE_") ? role : "ROLE_" + role;
    }

    @Transactional(readOnly = true)
    public AdminUserView get(Long id) {
        return view(load(id));
    }

    /** Corrects an account's email and/or phone. A blank value removes it. */
    @Transactional
    public AdminUserView updateContact(Long id, String email, String phone, Boolean emailVerified, Boolean phoneVerified,
                                       boolean takeFromOtherAccount, String reason) {
        User user = editable(id);
        Map<String, Object> before = state(user);
        if (email != null) {
            String e = email.strip().toLowerCase(Locale.ROOT);
            if (e.isEmpty()) {
                user.setEmail(null);
                user.setEmailVerified(false);
            } else {
                if (!e.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+") || e.length() > 255) bad("Enter a valid email address.");
                if (!e.equals(user.getEmail())) {
                    users.findByEmail(e).filter(o -> !o.getId().equals(user.getId())).ifPresent(other -> {
                        if (!takeFromOtherAccount) conflict("Account " + other.getId() + " already uses this email.");
                        other.setEmail(null);
                        other.setEmailVerified(false);
                        users.saveAndFlush(other);
                        audit.record(AdminActionType.UPDATE, "USER", other.getId(), SecurityUtils.getCurrentUserId(),
                                null, Map.of("action", "CONTACT_MOVED", "emailRemoved", true, "movedToAccount", user.getId()), reason);
                    });
                    user.setEmail(e);
                    user.setEmailVerified(false);
                }
            }
        }
        if (phone != null) {
            if (phone.isBlank()) {
                user.setPhone(null);
                user.setPhoneVerified(false);
            } else {
                String p = UserDetailsServiceImpl.mobile(phone.strip());
                if (p == null) bad("Enter a 10-digit mobile number, or one starting with + and the country code.");
                if (!p.equals(user.getPhone())) {
                    users.findByPhone(p).filter(o -> !o.getId().equals(user.getId())).ifPresent(other -> {
                        if (!takeFromOtherAccount) conflict("Account " + other.getId() + " already uses this mobile number.");
                        other.setPhone(null);
                        other.setPhoneVerified(false);
                        users.saveAndFlush(other);
                        audit.record(AdminActionType.UPDATE, "USER", other.getId(), SecurityUtils.getCurrentUserId(),
                                null, Map.of("action", "CONTACT_MOVED", "phoneRemoved", true, "movedToAccount", user.getId()), reason);
                    });
                    user.setPhone(p);
                    user.setPhoneVerified(false);
                }
            }
        }
        // The admin confirms they checked the contact belongs to this person; otherwise it waits for the person.
        if (Boolean.TRUE.equals(emailVerified) && user.getEmail() != null) user.setEmailVerified(true);
        if (Boolean.FALSE.equals(emailVerified)) user.setEmailVerified(false);
        if (Boolean.TRUE.equals(phoneVerified) && user.getPhone() != null) user.setPhoneVerified(true);
        if (Boolean.FALSE.equals(phoneVerified)) user.setPhoneVerified(false);
        users.saveAndFlush(user);
        audit.record(AdminActionType.UPDATE, "USER", user.getId(), SecurityUtils.getCurrentUserId(), before,
                Map.of("action", "CONTACT_CHANGED", "emailChanged", email != null, "phoneChanged", phone != null,
                        "emailVerified", user.getEmailVerified(), "phoneVerified", user.getPhoneVerified()), reason);
        return view(user);
    }

    @Transactional
    public AdminUserView setRoles(Long id, List<String> wanted, String reason) {
        User user = editable(id);
        Set<String> next = new TreeSet<>();
        for (String r : wanted == null ? List.<String>of() : wanted) {
            if (r == null || r.isBlank()) continue;
            String role = roleName(r);
            if (!ASSIGNABLE_ROLES.contains(role)) bad("Unknown role: " + r);
            next.add(role);
        }
        if (next.isEmpty()) next.add("ROLE_USER");
        Set<String> current = user.getRoles() == null ? Set.of() : Set.copyOf(user.getRoles());
        if (current.equals(next)) return view(user);
        boolean wasAdmin = current.stream().anyMatch(ADMIN_ROLES::contains);
        boolean staysAdmin = next.stream().anyMatch(ADMIN_ROLES::contains);
        if (wasAdmin && !staysAdmin) {
            if (user.getId().equals(SecurityUtils.getCurrentUserId())) conflict("You can't remove your own admin access.");
            ensureAnotherActiveAdmin();
        }
        Map<String, Object> before = state(user);
        user.setRoles(new java.util.HashSet<>(next));
        user.setRole(roles.findByRoleType(staysAdmin ? RoleType.ADMIN
                : next.contains("ROLE_SPA_OWNER") || next.contains("ROLE_SPA_MANAGER") ? RoleType.Spa_MANAGER : RoleType.CUSTOMER));
        endSessions(user);
        audit.record(AdminActionType.UPDATE, "USER", user.getId(), SecurityUtils.getCurrentUserId(), before,
                state(user, "ROLES_CHANGED"), reason);
        return view(user);
    }

    /** Turning an account off ends its sessions at once and stops every way of signing in. */
    @Transactional
    public AdminUserView setActive(Long id, boolean active, String reason) {
        User user = editable(id);
        if (Boolean.TRUE.equals(user.getIsActive()) == active) return view(user);
        if (!active) {
            if (user.getId().equals(SecurityUtils.getCurrentUserId())) conflict("You can't turn off your own account.");
            if (isAdmin(user)) ensureAnotherActiveAdmin();
        }
        Map<String, Object> before = state(user);
        user.setIsActive(active);
        user.setActive(active);
        if (!active) endSessions(user);
        else users.saveAndFlush(user);
        audit.record(AdminActionType.STATUS_CHANGE, "USER", user.getId(), SecurityUtils.getCurrentUserId(), before,
                state(user, active ? "REACTIVATED" : "SUSPENDED"), reason);
        return view(user);
    }

    /** Sets a new password the admin hands over privately. All of the account's sessions end. */
    @Transactional
    public AdminUserView setPassword(Long id, String newPassword, String reason) {
        User user = editable(id);
        if (newPassword == null || newPassword.length() < MIN_PASSWORD || newPassword.length() > 72)
            bad("Use " + MIN_PASSWORD + " to 72 characters.");
        if (newPassword.isBlank()) bad("The password can't be only spaces.");
        user.setPassword(passwords.encode(newPassword));
        endSessions(user);
        audit.record(AdminActionType.UPDATE, "USER", user.getId(), SecurityUtils.getCurrentUserId(), null,
                Map.of("action", "PASSWORD_SET", "passwordSet", true), reason);
        return view(user);
    }

    @Transactional
    public AdminUserView signOutEverywhere(Long id, String reason) {
        User user = load(id);
        endSessions(user);
        audit.record(AdminActionType.OTHER, "USER", user.getId(), SecurityUtils.getCurrentUserId(), null,
                Map.of("action", "SIGNED_OUT_EVERYWHERE", "sessionsEnded", true), reason);
        return view(user);
    }

    private void endSessions(User user) {
        user.setCredentialsChangedAt(OffsetDateTime.now());
        users.saveAndFlush(user);
        sessions.revokeAll(user.getId());
    }

    private void ensureAnotherActiveAdmin() {
        if (users.lockActiveWithAnyRole(ADMIN_ROLES).size() <= 1) conflict("This is the last active admin account. Make another admin first.");
    }

    private User load(Long id) {
        return users.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No account " + id + "."));
    }

    private User editable(Long id) {
        User user = load(id);
        if (user.getDataErasedAt() != null) conflict("This account's data was erased at the person's request; it can't be changed.");
        return user;
    }

    private static boolean isAdmin(User user) {
        return user.getRoles() != null && user.getRoles().stream().anyMatch(ADMIN_ROLES::contains);
    }

    /** For the audit log. Contact details are left out (the log redacts them anyway). */
    private static Map<String, Object> state(User user) {
        return state(user, null);
    }

    private static Map<String, Object> state(User user, String action) {
        Map<String, Object> s = new LinkedHashMap<>();
        if (action != null) s.put("action", action);
        s.put("roles", user.getRoles() == null ? List.of() : new TreeSet<>(user.getRoles()));
        s.put("active", Boolean.TRUE.equals(user.getIsActive()));
        return s;
    }

    static AdminUserView view(User u) {
        return new AdminUserView(u.getId(), u.getUsername(),
                u.getDisplayName() != null ? u.getDisplayName() : u.getName(), u.getEmail(), u.getEmailVerified(),
                u.getPhone(), u.getPhoneVerified(),
                u.getRoles() == null ? List.of() : List.copyOf(new TreeSet<>(u.getRoles())),
                Boolean.TRUE.equals(u.getIsActive()), com.nirvana.application.security.SessionAssurance.requiresMfa(u),
                u.getLastLoginAt(), u.getCreatedAt(), u.getDataErasedAt() != null);
    }

    private static void bad(String message) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static void conflict(String message) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, message);
    }
}
