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
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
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

    public record AdminUserView(Long id, String username, String name, String email, Boolean emailVerified,
                                String phone, Boolean phoneVerified, List<String> roles, boolean active,
                                boolean mfaRequired, OffsetDateTime lastLoginAt, OffsetDateTime createdAt,
                                boolean erased) {}

    @Transactional(readOnly = true)
    public Page<AdminUserView> search(String query, String role, int page, int size) {
        String q = query == null ? "" : query.strip();
        String text = q.isEmpty() ? null : "%" + q.toLowerCase(Locale.ROOT).replace("%", "").replace("_", "\\_") + "%";
        String digits = q.replaceAll("\\D", "");
        // Phones are stored as +91XXXXXXXXXX: match on the digits typed, ignoring spaces and the +.
        String phone = digits.length() >= 4 ? "%" + digits.substring(digits.length() >= 10 ? digits.length() - 10 : 0) + "%" : null;
        String r = role == null || role.isBlank() ? null : role.strip();
        return users.adminSearch(text, phone, r, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100)))
                .map(AdminUserService::view);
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
                                null, Map.of("emailRemoved", true, "movedToAccount", user.getId()), reason);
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
                                null, Map.of("phoneRemoved", true, "movedToAccount", user.getId()), reason);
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
                Map.of("emailChanged", email != null, "phoneChanged", phone != null,
                        "emailVerified", user.getEmailVerified(), "phoneVerified", user.getPhoneVerified()), reason);
        return view(user);
    }

    @Transactional
    public AdminUserView setRoles(Long id, List<String> wanted, String reason) {
        User user = editable(id);
        Set<String> next = new TreeSet<>();
        for (String r : wanted == null ? List.<String>of() : wanted) {
            if (r == null) continue;
            String role = r.strip().toUpperCase(Locale.ROOT);
            if (!role.startsWith("ROLE_")) role = "ROLE_" + role;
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
        audit.record(AdminActionType.UPDATE, "USER", user.getId(), SecurityUtils.getCurrentUserId(), before, state(user), reason);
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
        audit.record(AdminActionType.STATUS_CHANGE, "USER", user.getId(), SecurityUtils.getCurrentUserId(), before, state(user), reason);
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
                Map.of("passwordSet", true), reason);
        return view(user);
    }

    @Transactional
    public AdminUserView signOutEverywhere(Long id, String reason) {
        User user = load(id);
        endSessions(user);
        audit.record(AdminActionType.OTHER, "USER", user.getId(), SecurityUtils.getCurrentUserId(), null,
                Map.of("sessionsEnded", true), reason);
        return view(user);
    }

    private void endSessions(User user) {
        user.setCredentialsChangedAt(OffsetDateTime.now());
        users.saveAndFlush(user);
        sessions.revokeAll(user.getId());
    }

    private void ensureAnotherActiveAdmin() {
        if (users.countActiveWithAnyRole(ADMIN_ROLES) <= 1) conflict("This is the last active admin account. Make another admin first.");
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
        Map<String, Object> s = new LinkedHashMap<>();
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
