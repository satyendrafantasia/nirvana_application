package com.nirvana.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.security.UserPrincipal;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The plan-card fields an owner sets on a spa package, and what guests get back. */
@SpringBootTest(properties = "reliability.rate-limiting.enabled=false")
@AutoConfigureMockMvc @Transactional
class SpaPackagePresentationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired EntityManager em;

    long spa() { return db.queryForObject("SELECT MIN(s.id) FROM spa s JOIN spa_manager m ON m.id=s.spa_manager_id", Long.class); }

    UsernamePasswordAuthenticationToken owner(long spa) {
        long user = db.queryForObject("SELECT m.user_id FROM spa s JOIN spa_manager m ON m.id=s.spa_manager_id WHERE s.id=?", Long.class, spa);
        var p = new UserPrincipal(user, "plans", "plans@example.test", "", true, List.of(new SimpleGrantedAuthority("ROLE_SPA_OWNER")));
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    Map<String, Object> plan(String level, Map<String, Object> extra) {
        var body = new HashMap<String, Object>(Map.of("level", level, "price", 4999, "freeSessionsCount", 6, "status", "ACTIVE"));
        body.putAll(extra);
        return body;
    }

    JsonNode save(long spa, Map<String, Object> body, int expected) throws Exception {
        var res = mvc.perform(post("/api/v1/spa/" + spa + "/packages").with(authentication(owner(spa)))
                .contentType("application/json").content(json.writeValueAsBytes(body))).andReturn().getResponse();
        assertEquals(expected, res.getStatus(), res.getContentAsString());
        return res.getContentAsString().isBlank() ? null : json.readTree(res.getContentAsString());
    }

    JsonNode available(long spa) throws Exception {
        em.flush(); em.clear();
        var res = mvc.perform(get("/api/v1/spa/" + spa + "/packages/available")).andExpect(status().isOk()).andReturn();
        return json.readTree(res.getResponse().getContentAsString()).get("packages");
    }

    JsonNode find(JsonNode packages, String level) {
        for (var p : packages) if (level.equals(p.get("level").asText())) return p;
        return fail("No " + level + " package");
    }

    @Test void ownerSetsTaglineTierInclusionsAndHighlightAndGuestsSeeThemInOrder() throws Exception {
        long spa = spa();
        save(spa, plan("GOLD", Map.of("tagline", "  A monthly reset  ", "tierLabel", "Best value", "highlighted", true,
                "inclusions", List.of("Any 60-minute massage", " Steam room access ", "Free foot ritual"))), 200);

        var gold = find(available(spa), "GOLD");
        assertEquals("A monthly reset", gold.get("tagline").asText());
        assertEquals("Best value", gold.get("tierLabel").asText());
        assertTrue(gold.get("highlighted").asBoolean());
        assertEquals(List.of("Any 60-minute massage", "Steam room access", "Free foot ritual"),
                json.convertValue(gold.get("inclusions"), List.class));

        // Reordering and shortening the list replaces it; omitted fields keep their values.
        save(spa, plan("GOLD", Map.of("inclusions", List.of("Free foot ritual", "Any 60-minute massage"))), 200);
        gold = find(available(spa), "GOLD");
        assertEquals(List.of("Free foot ritual", "Any 60-minute massage"), json.convertValue(gold.get("inclusions"), List.class));
        assertEquals("Best value", gold.get("tierLabel").asText());

        // Highlighting a second plan clears the first: one plan per spa stands out.
        save(spa, plan("PLATINUM", Map.of("highlighted", true)), 200);
        var packages = available(spa);
        assertTrue(find(packages, "PLATINUM").get("highlighted").asBoolean());
        assertFalse(find(packages, "GOLD").get("highlighted").asBoolean());
        assertEquals(0, find(packages, "PLATINUM").get("inclusions").size());

        // Blank text clears a label back to the level name.
        save(spa, plan("GOLD", Map.of("tierLabel", " ", "tagline", "")), 200);
        gold = find(available(spa), "GOLD");
        assertTrue(gold.get("tierLabel").isNull());
        assertTrue(gold.get("tagline").isNull());
    }

    @Test void rejectsTooManyOrOverlongCardDetails() throws Exception {
        long spa = spa();
        var many = new ArrayList<String>();
        for (int i = 0; i < 13; i++) many.add("Item " + i);
        save(spa, plan("DIAMOND", Map.of("inclusions", many)), 400);
        save(spa, plan("DIAMOND", Map.of("inclusions", List.of("x".repeat(121)))), 400);
        save(spa, plan("DIAMOND", Map.of("tierLabel", "x".repeat(25))), 400);
        save(spa, plan("DIAMOND", Map.of("tagline", "x".repeat(121))), 400);
    }
}
