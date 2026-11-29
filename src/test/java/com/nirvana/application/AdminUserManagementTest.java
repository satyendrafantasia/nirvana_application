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
}
