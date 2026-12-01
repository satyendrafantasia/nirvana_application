package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.model.User;
import com.nirvana.application.model.enums.RoleType;
import com.nirvana.application.repository.RoleRepository;
import com.nirvana.application.repository.UserRepository;
import com.nirvana.application.security.UserPrincipal;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** Admins correct accounts from the staff screens; the safeguards keep them from locking the platform out. */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class AdminUserManagementTest {
    @Autowired MockMvc mvc;
    @Autowired UserRepository users;
    @Autowired RoleRepository roles;
    @Autowired PasswordEncoder passwords;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired jakarta.persistence.EntityManager em;

    private final String tag = UUID.randomUUID().toString().substring(0, 8);
    private final String password = UUID.randomUUID().toString();

    private User account(String name, Set<String> roleNames, String phoneDigits) {
        boolean admin = roleNames.stream().anyMatch(r -> r.contains("ADMIN"));
        return users.saveAndFlush(User.builder().role(roles.findByRoleType(admin ? RoleType.ADMIN : RoleType.CUSTOMER))
                .roles(new java.util.HashSet<>(roleNames)).username(name + "-" + tag).name(name + " " + tag)
                .email(name + "-" + tag + "@example.test").emailVerified(true)
                .phone(phoneDigits == null ? null : "+91" + phoneDigits).phoneVerified(phoneDigits != null)
                .active(true).isActive(true).password(passwords.encode(password)).build());
    }

    private String digits(int salt) {
        return "8" + String.format("%09d", Math.abs((tag + salt).hashCode()) % 1_000_000_000);
    }

    private static Authentication as(User u) {
        var p = UserPrincipal.fromUser(u);
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    private JsonNode ok(MockHttpServletRequestBuilder req, Authentication who) throws Exception {
        var res = mvc.perform(req.with(authentication(who))).andReturn().getResponse();
        assertEquals(200, res.getStatus(), res.getContentAsString());
        return json.readTree(res.getContentAsString());
    }

    private int status(MockHttpServletRequestBuilder req, Authentication who) throws Exception {
        return mvc.perform(req.with(authentication(who))).andReturn().getResponse().getStatus();
    }

    private MockHttpServletRequestBuilder body(MockHttpServletRequestBuilder req, Object body) throws Exception {
        return req.contentType("application/json").content(json.writeValueAsBytes(body));
    }

    private int signIn(String name, String pass) throws Exception {
        return mvc.perform(post("/api/auth/login").with(r -> { r.setRemoteAddr("192.0.2.142"); return r; })
                .contentType("application/json").content(json.writeValueAsBytes(Map.of("username", name, "password", pass))))
                .andReturn().getResponse().getStatus();
    }

    @Test void onlyAdminsReachTheUserScreens() throws Exception {
        User member = account("member", Set.of("ROLE_USER"), null);
        User owner = account("owner", Set.of("ROLE_SPA_OWNER"), null);
        assertEquals(403, status(get("/api/admin/users"), as(member)));
        assertEquals(403, status(get("/api/admin/users"), as(owner)));
        assertEquals(403, status(body(put("/api/admin/users/" + member.getId() + "/roles"), Map.of("roles", List.of("ROLE_ADMIN"))), as(owner)));
    }

    @Test void findsAccountsByEmailNameOrPhoneDigits() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        String d = digits(1);
        User member = account("findme", Set.of("ROLE_USER"), d);
        for (String q : List.of("findme-" + tag.toUpperCase(), "FINDME " + tag, d.substring(0, 5) + " " + d.substring(5), "0" + d)) {
            JsonNode page = ok(get("/api/admin/users").param("q", q), as(admin));
            assertTrue(page.get("items").findValuesAsText("id").contains(member.getId().toString()), q);
        }
        JsonNode admins = ok(get("/api/admin/users").param("q", tag).param("role", "ROLE_ADMIN"), as(admin));
        assertEquals(List.of(admin.getId().toString()), admins.get("items").findValuesAsText("id"));
    }

    @Test void movesAPhoneFromAnotherAccountOnlyWhenAskedAndLogsIt() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        String d = digits(2);
        User holder = account("holder", Set.of("ROLE_USER"), d);
        User target = account("target", Set.of("ROLE_USER"), null);
        String path = "/api/admin/users/" + target.getId() + "/contact";

        assertEquals(409, status(body(patch(path), Map.of("phone", d)), as(admin)));
        JsonNode moved = ok(body(patch(path), Map.of("phone", d, "phoneVerified", true, "takeFromOtherAccount", true,
                "email", " New-" + tag + "@Example.TEST ", "reason", "duplicate number")), as(admin));
        assertEquals("+91" + d, moved.get("phone").asText());
        assertTrue(moved.get("phoneVerified").asBoolean());
        assertEquals("new-" + tag + "@example.test", moved.get("email").asText());
        assertFalse(moved.get("emailVerified").asBoolean(), "a new email waits for the person unless the admin confirms it");
        assertNull(users.findById(holder.getId()).orElseThrow().getPhone());
        assertEquals(400, status(body(patch(path), Map.of("phone", "12345")), as(admin)));

        Integer logged = jdbc.queryForObject("SELECT COUNT(*) FROM admin_action_log WHERE entity_type='USER' AND entity_id IN (?,?)",
                Integer.class, holder.getId(), target.getId());
        assertEquals(2, logged);
        String after = jdbc.queryForObject("SELECT after_state FROM admin_action_log WHERE entity_type='USER' AND entity_id=?",
                String.class, target.getId());
        assertFalse(after.contains(d), "the log keeps no phone number");
    }

    @Test void changesRolesButNeverAnAdminsOwnAccess() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        User other = account("other", Set.of("ROLE_ADMIN"), null);
        User member = account("member", Set.of("ROLE_USER"), null);

        JsonNode owner = ok(body(put("/api/admin/users/" + member.getId() + "/roles"), Map.of("roles", List.of("spa_owner", "ROLE_USER"))), as(admin));
        assertEquals(List.of("ROLE_SPA_OWNER", "ROLE_USER"), json.convertValue(owner.get("roles"), List.class));
        assertTrue(owner.get("mfaRequired").asBoolean(), "an owner now needs their second factor");
        assertEquals(RoleType.Spa_MANAGER, users.findById(member.getId()).orElseThrow().getRole().getRoleType());

        assertEquals(400, status(body(put("/api/admin/users/" + member.getId() + "/roles"), Map.of("roles", List.of("ROLE_GOD"))), as(admin)));
        assertEquals(409, status(body(put("/api/admin/users/" + admin.getId() + "/roles"), Map.of("roles", List.of("ROLE_USER"))), as(admin)));
        assertEquals(409, status(body(put("/api/admin/users/" + admin.getId() + "/status"), Map.of("active", false)), as(admin)));
        ok(body(put("/api/admin/users/" + other.getId() + "/roles"), Map.of("roles", List.of("ROLE_USER"))), as(admin));
    }

    @Test void turningAnAccountOffStopsSignInAndANewPasswordWorks() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        User member = account("member", Set.of("ROLE_USER"), null);
        String name = member.getUsername();
        assertEquals(200, signIn(name, password));

        JsonNode off = ok(body(put("/api/admin/users/" + member.getId() + "/status"), Map.of("active", false, "reason", "abuse")), as(admin));
        assertFalse(off.get("active").asBoolean());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM refresh_token WHERE user_id=? AND revoked_at IS NULL", Integer.class, member.getId()));
        assertNotEquals(200, signIn(name, password));
        ok(body(put("/api/admin/users/" + member.getId() + "/status"), Map.of("active", true)), as(admin));

        String fresh = "Fresh-" + UUID.randomUUID();
        assertEquals(400, status(body(put("/api/admin/users/" + member.getId() + "/password"), Map.of("newPassword", "short")), as(admin)));
        ok(body(put("/api/admin/users/" + member.getId() + "/password"), Map.of("newPassword", fresh)), as(admin));
        assertEquals(401, signIn(name, password));
        assertEquals(200, signIn(member.getEmail(), fresh));
    }

    private List<String> ids(JsonNode page) {
        return page.get("items").findValuesAsText("id");
    }

    @Test void filtersByStatusRoleAndSignUpDayAndSorts() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        User early = account("early", Set.of("ROLE_USER"), null);
        User late = account("late", Set.of("ROLE_USER"), null);
        User off = account("off", Set.of("ROLE_SPA_OWNER"), null);
        jdbc.update("UPDATE app_user SET created_at='2024-03-01 10:00:00', last_login_at='2024-03-02 10:00:00' WHERE id=?", early.getId());
        jdbc.update("UPDATE app_user SET created_at='2024-06-15 10:00:00' WHERE id=?", late.getId());
        jdbc.update("UPDATE app_user SET created_at='2024-09-30 10:00:00', is_active=0 WHERE id=?", off.getId());
        jdbc.update("UPDATE app_user SET created_at='2024-12-01 10:00:00' WHERE id=?", admin.getId());
        em.clear(); // the rows above changed behind JPA's back

        JsonNode suspended = ok(get("/api/admin/users").param("q", tag).param("status", "suspended"), as(admin));
        assertEquals(List.of(off.getId().toString()), ids(suspended));
        assertFalse(suspended.get("items").get(0).get("active").asBoolean());

        JsonNode active = ok(get("/api/admin/users").param("q", tag).param("status", "ACTIVE").param("sort", "createdAt").param("dir", "asc"), as(admin));
        assertEquals(List.of(early.getId().toString(), late.getId().toString(), admin.getId().toString()), ids(active));

        JsonNode window = ok(get("/api/admin/users").param("q", tag).param("joinedFrom", "2024-03-01").param("joinedTo", "2024-06-15"), as(admin));
        assertEquals(List.of(late.getId().toString(), early.getId().toString()), ids(window), "both ends of the range are included, newest first");

        JsonNode owners = ok(get("/api/admin/users").param("q", tag).param("role", "spa_owner"), as(admin));
        assertEquals(List.of(off.getId().toString()), ids(owners));

        JsonNode byLogin = ok(get("/api/admin/users").param("q", tag).param("sort", "lastLoginAt").param("dir", "desc"), as(admin));
        assertEquals(early.getId().toString(), ids(byLogin).get(0), "people who signed in come before people who never did");

        JsonNode paged = ok(get("/api/admin/users").param("q", tag).param("size", "2").param("page", "1"), as(admin));
        assertEquals(4, paged.get("total").asInt());
        assertEquals(2, paged.get("pages").asInt());
        assertEquals(1, paged.get("page").asInt());
        assertEquals(List.of(late.getId().toString(), early.getId().toString()), ids(paged));

        JsonNode byId = ok(get("/api/admin/users").param("q", late.getId().toString()), as(admin));
        assertTrue(ids(byId).contains(late.getId().toString()), "an account number finds the account");
    }

    @Test void rejectsBadListParametersWithTheStandardErrorShape() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        for (var bad : List.of(get("/api/admin/users").param("sort", "password"),
                get("/api/admin/users").param("status", "deleted"),
                get("/api/admin/users").param("size", "500"),
                get("/api/admin/users").param("page", "-1"),
                get("/api/admin/users").param("dir", "sideways"),
                get("/api/admin/users").param("joinedFrom", "2024-13-40"),
                get("/api/admin/users").param("role", "ROLE_GOD"),
                get("/api/admin/users").param("joinedFrom", "2024-06-02").param("joinedTo", "2024-06-01"))) {
            var res = mvc.perform(bad.with(authentication(as(admin)))).andReturn().getResponse();
            assertEquals(400, res.getStatus(), res.getContentAsString());
            JsonNode error = json.readTree(res.getContentAsString());
            assertEquals(400, error.get("status").asInt());
            assertTrue(error.hasNonNull("message"), res.getContentAsString());
            assertTrue(error.get("path").asText().startsWith("/api/admin/users"));
        }
        assertEquals(400, status(body(put("/api/admin/users/" + admin.getId() + "/status"), Map.of("reason", "no flag")), as(admin)));
        assertEquals(400, status(body(put("/api/admin/users/" + admin.getId() + "/roles"), Map.of("reason", "no roles")), as(admin)));
        assertEquals(400, status(body(put("/api/admin/users/" + admin.getId() + "/status"),
                Map.of("active", true, "reason", "x".repeat(501))), as(admin)));
        assertEquals(404, status(get("/api/admin/users/999999999"), as(admin)));
    }

    @Test void detailAndActivityNeverExposeSecrets() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        User member = account("member", Set.of("ROLE_USER"), digits(3));
        assertEquals(200, signIn(member.getUsername(), password));
        for (String path : List.of("", "/activity", "/history", "/overview")) {
            var res = mvc.perform(get("/api/admin/users/" + member.getId() + path).with(authentication(as(admin)))).andReturn().getResponse();
            assertEquals(200, res.getStatus(), path + " " + res.getContentAsString());
            String text = res.getContentAsString().toLowerCase(java.util.Locale.ROOT);
            for (String secret : List.of("password", "hash", "salt", "token", "\"$2"))
                assertFalse(text.contains(secret), path + " leaks " + secret + ": " + text);
        }
        JsonNode list = ok(get("/api/admin/users").param("q", member.getUsername()), as(admin));
        assertFalse(list.toString().toLowerCase(java.util.Locale.ROOT).contains("password"));

        JsonNode activity = ok(get("/api/admin/users/" + member.getId() + "/activity"), as(admin));
        assertTrue(activity.get("activeSessions").asInt() >= 1, activity.toString());
        assertTrue(activity.get("spas").isArray());
        assertTrue(activity.get("packages").isArray());
        assertTrue(activity.get("payments").isArray());

        ok(body(post("/api/admin/users/" + member.getId() + "/sign-out"), Map.of("reason", "lost phone")), as(admin));
        JsonNode after = ok(get("/api/admin/users/" + member.getId() + "/activity"), as(admin));
        assertEquals(0, after.get("activeSessions").asInt());
        assertTrue(after.hasNonNull("sessionsEndedAt"));
    }

    @Test void showsTheSpasAPersonRuns() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        User owner = account("owner", Set.of("ROLE_SPA_OWNER"), null);
        Long spaId = jdbc.queryForObject("SELECT id FROM spa ORDER BY id LIMIT 1", Long.class);
        org.junit.jupiter.api.Assumptions.assumeTrue(spaId != null, "needs a seeded spa");
        jdbc.update("INSERT INTO spa_desk_staff (spa_id, user_id, added_by, added_at) VALUES (?, ?, ?, UTC_TIMESTAMP(6))",
                spaId, owner.getId(), admin.getId());
        JsonNode activity = ok(get("/api/admin/users/" + owner.getId() + "/activity"), as(admin));
        assertEquals(spaId.longValue(), activity.get("spas").get(0).get("id").asLong());
        assertEquals("FRONT_DESK", activity.get("spas").get(0).get("relation").asText());
    }

    @Test void supportCanLookButNotChangeAndCustomersCantDoEither() throws Exception {
        User support = account("support", Set.of("ROLE_SUPPORT"), null);
        User member = account("member", Set.of("ROLE_USER"), null);
        User other = account("other", Set.of("ROLE_USER"), null);
        ok(get("/api/admin/users").param("q", tag), as(support));
        ok(get("/api/admin/users/" + member.getId() + "/activity"), as(support));
        assertEquals(403, status(get("/api/admin/users/" + member.getId() + "/history"), as(support)));
        assertEquals(403, status(body(put("/api/admin/users/" + member.getId() + "/status"), Map.of("active", false)), as(support)));
        assertEquals(403, status(post("/api/admin/users/" + member.getId() + "/sign-out"), as(support)));
        for (String path : List.of("", "/" + other.getId(), "/" + other.getId() + "/activity", "/" + other.getId() + "/history"))
            assertEquals(403, status(get("/api/admin/users" + path), as(member)), path);
        assertEquals(403, status(post("/api/admin/users/" + other.getId() + "/sign-out"), as(member)));
        assertEquals(403, status(body(put("/api/admin/users/" + other.getId() + "/status"), Map.of("active", false)), as(member)));
    }

    @Test void theLastActiveAdminCantBeSuspendedOrDemoted() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        User last = account("last", Set.of("ROLE_PLATFORM_ADMIN"), null);
        // Leave `last` as the only active admin. The acting admin's session is still valid for this request.
        jdbc.update("""
                UPDATE app_user SET is_active = 0 WHERE id <> ? AND id IN
                  (SELECT user_id FROM user_roles WHERE role IN ('ROLE_ADMIN','ROLE_PLATFORM_ADMIN'))""", last.getId());
        em.clear();
        assertEquals(409, status(body(put("/api/admin/users/" + last.getId() + "/status"), Map.of("active", false)), as(admin)));
        assertEquals(409, status(body(put("/api/admin/users/" + last.getId() + "/roles"), Map.of("roles", List.of("ROLE_USER"))), as(admin)));
        assertTrue(users.findById(last.getId()).orElseThrow().getIsActive());
        Integer logged = jdbc.queryForObject("SELECT COUNT(*) FROM admin_action_log WHERE entity_type='USER' AND entity_id=?",
                Integer.class, last.getId());
        assertEquals(0, logged, "refused actions change nothing and log nothing");
    }

    @Test void everyActionIsAuditedWithWhoWhatAndBeforeAfter() throws Exception {
        User admin = account("admin", Set.of("ROLE_ADMIN"), null);
        User member = account("member", Set.of("ROLE_USER"), null);
        String path = "/api/admin/users/" + member.getId();
        ok(body(put(path + "/status"), Map.of("active", false, "reason", "chargeback fraud")), as(admin));
        ok(body(put(path + "/status"), Map.of("active", true, "reason", "cleared")), as(admin));
        ok(body(put(path + "/roles"), Map.of("roles", List.of("ROLE_USER", "ROLE_SUPPORT"))), as(admin));
        ok(body(post(path + "/sign-out"), Map.of("reason", "new device")), as(admin));
        ok(body(put(path + "/status"), Map.of("active", true)), as(admin)); // already on: no change, no entry

        JsonNode history = ok(get(path + "/history"), as(admin));
        assertEquals(List.of("SIGNED_OUT_EVERYWHERE", "ROLES_CHANGED", "REACTIVATED", "SUSPENDED"),
                history.findValuesAsText("action"));
        for (JsonNode entry : history) {
            assertEquals(admin.getId().longValue(), entry.get("actorId").asLong());
            assertTrue(entry.hasNonNull("at"));
        }
        JsonNode suspended = history.get(3);
        assertEquals("chargeback fraud", suspended.get("reason").asText());
        assertEquals("STATUS_CHANGE", suspended.get("type").asText());
        assertTrue(json.readTree(suspended.get("before").asText()).get("active").asBoolean());
        assertFalse(json.readTree(suspended.get("after").asText()).get("active").asBoolean());
        JsonNode roles = history.get(1);
        assertEquals(List.of("ROLE_USER"), json.convertValue(json.readTree(roles.get("before").asText()).get("roles"), List.class));
        assertEquals(List.of("ROLE_SUPPORT", "ROLE_USER"), json.convertValue(json.readTree(roles.get("after").asText()).get("roles"), List.class));
    }
}
