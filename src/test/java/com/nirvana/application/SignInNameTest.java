package com.nirvana.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.model.User;
import com.nirvana.application.model.enums.RoleType;
import com.nirvana.application.repository.RoleRepository;
import com.nirvana.application.repository.UserRepository;
import com.nirvana.application.security.Roles;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** The sign-in form asks for "Email or mobile number"; each of those, or the username, finds the account. */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class SignInNameTest {
    @Autowired MockMvc mvc;
    @Autowired UserRepository users;
    @Autowired RoleRepository roles;
    @Autowired PasswordEncoder passwords;
    @Autowired ObjectMapper json;

    private int signIn(String name, String password) throws Exception {
        return mvc.perform(post("/api/auth/login").with(request -> {
            // Exercise the sign-in aliases within one client's quota, independently of other suites.
            request.setRemoteAddr("192.0.2.141");
            return request;
        }).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("username", name, "password", password)))).andReturn().getResponse().getStatus();
    }

    @Test void emailMobileOrUsernameSignsIn() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        String email = "signin-" + tag + "@example.test", password = UUID.randomUUID().toString();
        String digits = "9" + String.format("%09d", Math.abs(tag.hashCode()) % 1_000_000_000);
        users.saveAndFlush(User.builder().role(roles.findByRoleType(RoleType.CUSTOMER)).roles(Set.of(Roles.USER))
                .username("member-" + tag).email(email).emailVerified(true).phone("+91" + digits).phoneVerified(true)
                .active(true).isActive(true).password(passwords.encode(password)).build());

        String spaced = digits.substring(0, 5) + " " + digits.substring(5);
        for (String name : List.of("member-" + tag, email, " " + email.toUpperCase() + " ", digits, "+91" + digits,
                "+91 " + spaced, "0" + digits, "91" + digits))
            assertEquals(200, signIn(name, password), name);

        assertEquals(401, signIn(email, password + "x"), "a wrong password is still refused");
        assertEquals(401, signIn("nobody-" + tag + "@example.test", password));
        assertEquals(401, signIn("12345", password), "too short to be a mobile number");
    }
}
