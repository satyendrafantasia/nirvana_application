package com.nirvana.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.config.EmailProperties;
import com.nirvana.application.otp.sender.EmailSender;
import com.nirvana.application.security.UserPrincipal;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The public Contact us form: what it stores, who is emailed, what it refuses, and the Staff screen behind it. */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class ContactMessageTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired ObjectMapper json;
    @Autowired EmailProperties emailProperties;
    @MockitoBean EmailSender email;

    @AfterEach void restoreEmail() { emailProperties.setEnabled(false); }

    /** A fresh address per request keeps the shared per-minute request window from carrying over. */
    static String ip() {
        var r = ThreadLocalRandom.current();
        return "10." + r.nextInt(256) + "." + r.nextInt(256) + "." + r.nextInt(1, 255);
    }

    Map<String, Object> form() {
        var form = new HashMap<String, Object>();
        form.put("name", "Asha Rao");
        form.put("email", "asha@example.test");
        form.put("phone", "+91 98765 43210");
        form.put("topic", "PARTNERSHIP");
        form.put("message", "I run a spa in Pune and would like to list it on Nirvana.");
        form.put("consent", true);
        form.put("website", "");
        return form;
    }

    int send(Map<String, Object> form, String from) throws Exception {
        return mvc.perform(post("/api/public/contact/messages").contentType("application/json")
                .with(r -> { r.setRemoteAddr(from); return r; })
                .content(json.writeValueAsBytes(form))).andReturn().getResponse().getStatus();
    }

    int count() { return db.queryForObject("SELECT COUNT(*) FROM contact_message", Integer.class); }

    MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, String role) {
        var p = new UserPrincipal(1L, "staff", "staff@example.test", "", true, List.of(new SimpleGrantedAuthority(role)));
        return req.with(authentication(new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities())));
    }

    @Test void storesTheMessageWithoutEmailWhenEmailIsOff() throws Exception {
        emailProperties.setEnabled(false);
        int before = count();
        assertEquals(202, send(form(), ip()));
        assertEquals(before + 1, count());
        var row = db.queryForMap("SELECT * FROM contact_message ORDER BY id DESC LIMIT 1");
        assertEquals("Asha Rao", row.get("name"));
        assertEquals("asha@example.test", row.get("email"));
        assertEquals("+91 98765 43210", row.get("phone"));
        assertEquals("PARTNERSHIP", row.get("topic"));
        assertNotNull(row.get("consent_at"));
        assertNull(row.get("notified_at"));
        assertNull(row.get("handled_at"));
        assertEquals(64, row.get("ip_hash").toString().length());
        verifyNoInteractions(email);
    }

    @Test void emailsTheTeamWhenEmailIsOn() throws Exception {
        emailProperties.setEnabled(true);
        assertEquals(202, send(form(), ip()));
        verify(email).sendOtpEmail(eq("contact@nirvana-spa.in"), contains("Partnership"), contains("list it on Nirvana"));
        assertNotNull(db.queryForObject("SELECT notified_at FROM contact_message ORDER BY id DESC LIMIT 1", Object.class));
    }

    @Test void keepsTheMessageWhenTheEmailFails() throws Exception {
        emailProperties.setEnabled(true);
        doThrow(new RuntimeException("SES down")).when(email).sendOtpEmail(anyString(), anyString(), anyString());
        int before = count();
        assertEquals(202, send(form(), ip()));
        assertEquals(before + 1, count());
        assertNull(db.queryForObject("SELECT notified_at FROM contact_message ORDER BY id DESC LIMIT 1", Object.class));
    }

    @Test void aFilledHoneypotIsAcceptedButNotStored() throws Exception {
        emailProperties.setEnabled(true);
        var bot = form();
        bot.put("website", "https://spam.example");
        int before = count();
        assertEquals(202, send(bot, ip()));
        assertEquals(before, count());
        verifyNoInteractions(email);
    }

    @Test void refusesIncompleteOrInvalidMessages() throws Exception {
        int before = count();
        for (var change : List.<Map<String, Object>>of(
                Map.of("name", " "), Map.of("email", "not-an-email"), Map.of("phone", "call me"),
                Map.of("topic", "SALES"), Map.of("message", "hi"), Map.of("consent", false))) {
            var bad = form();
            bad.putAll(change);
            assertEquals(400, send(bad, ip()), "should refuse " + change);
        }
        var noPhone = form();
        noPhone.remove("phone");
        assertEquals(202, send(noPhone, ip()));
        assertEquals(before + 1, count());
    }

    @Test void capsMessagesPerAddressPerHour() throws Exception {
        String from = ip();
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(from.getBytes(StandardCharsets.UTF_8)));
        // Four messages earlier this hour and one from yesterday: one more is still allowed.
        for (int i = 0; i < 4; i++) earlier(hash, "TIMESTAMPADD(MINUTE, -20, UTC_TIMESTAMP(6))");
        earlier(hash, "TIMESTAMPADD(DAY, -1, UTC_TIMESTAMP(6))");
        assertEquals(202, send(form(), from));
        int before = count();
        assertEquals(429, send(form(), from));
        assertEquals(before, count());
        assertEquals(202, send(form(), ip())); // another address is unaffected
    }

    void earlier(String ipHash, String at) {
        db.update("INSERT INTO contact_message(name,email,topic,message,consent_at,ip_hash,created_at) VALUES "
                + "('Earlier','earlier@example.test','OTHER','An earlier message',UTC_TIMESTAMP(6),?," + at + ")", ipHash);
    }

    @Test void staffReadAndMarkMessagesHandled() throws Exception {
        assertEquals(202, send(form(), ip()));
        long id = db.queryForObject("SELECT MAX(id) FROM contact_message", Long.class);

        assertEquals(401, mvc.perform(get("/api/admin/contact-messages")).andReturn().getResponse().getStatus());
        assertEquals(403, mvc.perform(as(get("/api/admin/contact-messages"), "ROLE_USER")).andReturn().getResponse().getStatus());

        mvc.perform(as(get("/api/admin/contact-messages"), "ROLE_ADMIN")).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(id)).andExpect(jsonPath("$[0].topic").value("PARTNERSHIP"));
        assertEquals(403, mvc.perform(as(put("/api/admin/contact-messages/" + id + "/handled"), "ROLE_USER"))
                .andReturn().getResponse().getStatus());
        mvc.perform(as(put("/api/admin/contact-messages/" + id + "/handled"), "ROLE_ADMIN")).andExpect(status().isOk());
        assertNotNull(db.queryForObject("SELECT handled_at FROM contact_message WHERE id=?", Object.class, id));
        assertEquals(1L, db.queryForObject("SELECT handled_by FROM contact_message WHERE id=?", Long.class, id));
        mvc.perform(as(get("/api/admin/contact-messages?state=HANDLED"), "ROLE_ADMIN"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(id));

        mvc.perform(as(put("/api/admin/contact-messages/" + id + "/handled?handled=false"), "ROLE_ADMIN")).andExpect(status().isOk());
        assertNull(db.queryForObject("SELECT handled_at FROM contact_message WHERE id=?", Object.class, id));
        mvc.perform(as(put("/api/admin/contact-messages/999999999/handled"), "ROLE_ADMIN")).andExpect(status().isNotFound());
    }
}
