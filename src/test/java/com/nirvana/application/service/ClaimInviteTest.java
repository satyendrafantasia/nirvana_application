package com.nirvana.application.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.otp.OtpPurpose;
import com.nirvana.application.otp.OtpVerification;
import com.nirvana.application.otp.OtpVerificationRepository;
import com.nirvana.application.security.UserPrincipal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;
import software.amazon.awssdk.services.sns.SnsClient;
import software.amazon.awssdk.services.sns.model.PublishRequest;
import software.amazon.awssdk.services.sns.model.PublishResponse;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Claim invites: issuing, the landing page, taking over a spa, falling back to review, and limits. */
@SpringBootTest @AutoConfigureMockMvc @Transactional
@TestPropertySource(properties = {"spa-alerts.sms.enabled=true", "spa-alerts.sms.templates.claim-invite=1107000000000000001",
        "spa-alerts.channel=SMS", "spa-alerts.enabled=false", "app.scheduling.enabled=false"})
class ClaimInviteTest {
    private static final String LISTED = "+919876501234";
    private static final AtomicInteger IPS = new AtomicInteger(1);

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired OtpVerificationRepository otps;
    @Autowired ClaimInviteService invites;
    @MockitoBean SnsClient sns;

    long spa;
    long lead;
    /** The shared rate window outlives each test's transaction, so every test gets its own address. */
    String ip;

    @BeforeEach void importedSpa() {
        int n = IPS.getAndIncrement();
        ip = "10.77." + (n / 250) + "." + (n % 250 + 1);
        spa = jdbc.queryForObject("SELECT MIN(spa_id) FROM service", Long.class);
        String place = "invite_" + UUID.randomUUID().toString().substring(0, 8);
        jdbc.update("DELETE FROM spa_listing_claim WHERE spa_id=?", spa);
        jdbc.update("""
                UPDATE spa SET meta=JSON_OBJECT('onboardedFromLead',1,'starterMenu',true), google_place_id=?, spa_manager_id=NULL,
                is_active=1, phone='+91 98765 01234' WHERE id=?""", place, spa);
        jdbc.update("INSERT INTO spa_lead(name,source,status,spa_id,imported_at,updated_at) VALUES ('Imported spa','test','ONBOARDED',?,NOW(),NOW())", spa);
        lead = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        when(sns.publish(any(PublishRequest.class))).thenReturn(PublishResponse.builder().messageId("m").build());
    }

    private MockHttpServletRequestBuilder from(MockHttpServletRequestBuilder request) {
        return request.with(r -> { r.setRemoteAddr(ip); return r; });
    }

    private UsernamePasswordAuthenticationToken auth(long id, String role) {
        var p = new UserPrincipal(id, "invite-test", "invite-test@example.test", "", true, List.of(new SimpleGrantedAuthority(role)));
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    /** A customer account, with a verified mobile when {@code phone} is given. */
    private long customer(String phone) throws Exception {
        String token = UUID.randomUUID().toString();
        var v = new OtpVerification();
        v.setVerificationId(UUID.randomUUID().toString()); v.setEmail(token + "@example.test"); v.setOtpCode("000000");
        v.setExpiresAt(OffsetDateTime.now().plusMinutes(5)); v.setAttempts(0); v.setMaxAttempts(5); v.setVerified(true);
        v.setPurpose(OtpPurpose.REGISTRATION); v.setRegistrationToken(token); v.setRegistrationTokenExpiresAt(OffsetDateTime.now().plusMinutes(5));
        v.setRegistrationConsumed(false); v.setLoginConsumed(false); v.setPasswordResetConsumed(false); otps.saveAndFlush(v);
        String body = json.writeValueAsString(Map.of("accountType", "CUSTOMER", "registrationToken", token, "fullName", "Asha Rao",
                "password", "CustomerTest123!", "acceptPrivacyPolicy", true));
        // Each sign-up comes from its own address: the sign-up rate limit is shared with other test classes.
        int n = IPS.getAndIncrement();
        String address = "10.78." + (n / 250) + "." + (n % 250 + 1);
        long id = json.readTree(mvc.perform(post("/api/auth/register/complete").with(r -> { r.setRemoteAddr(address); return r; })
                        .contentType("application/json").content(body))
                .andReturn().getResponse().getContentAsString()).get("user").get("id").asLong();
        if (phone != null) jdbc.update("UPDATE app_user SET phone=?, phone_verified=1 WHERE id=?", phone, id);
        return id;
    }

    private String accept(String token) {
        return "{\"ownerName\":\"Asha Rao\",\"authorised\":true,\"termsVersion\":\"" + ListingClaimService.TERMS_VERSION + "\"}";
    }

    private String issue() {
        return invites.issue(spa, LISTED, "ADMIN", "SMS", 1L).token();
    }

    @Test void tokenIsStoredOnlyAsAHashAndTheLandingPageShowsTheSpa() throws Exception {
        String token = issue();
        assertEquals(43, token.length());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM spa_claim_invite WHERE token_hash=? OR phone=?", Long.class, token, token));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM spa_claim_invite WHERE token_hash=?", Long.class, ClaimInviteService.hash(token)));
        mvc.perform(from(get("/api/public/claim-invites/" + token)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("VALID"))
                .andExpect(jsonPath("$.invitedPhone").value(LISTED))
                .andExpect(jsonPath("$.maskedPhone").value(org.hamcrest.Matchers.endsWith("1234")))
                .andExpect(jsonPath("$.accountPhoneMatches").doesNotExist());
        mvc.perform(from(get("/api/public/claim-invites/" + token.substring(1) + "x"))).andExpect(status().isNotFound());
        mvc.perform(from(get("/api/public/claim-invites/short"))).andExpect(status().isNotFound());
    }

    @Test void theInvitedPhonesAccountTakesTheSpaOverAtOnceAndTheLinkWorksOnce() throws Exception {
        long user = customer(LISTED);
        var owner = authentication(auth(user, "ROLE_USER"));
        String token = issue();
        mvc.perform(from(get("/api/public/claim-invites/" + token)).with(owner)).andExpect(jsonPath("$.accountPhoneMatches").value(true));
        mvc.perform(from(post("/api/claim-invites/" + token + "/accept")).with(owner).contentType("application/json").content(accept(token)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED")).andExpect(jsonPath("$.spaId").value(spa));

        assertEquals(user, jdbc.queryForObject("SELECT m.user_id FROM spa s JOIN spa_manager m ON m.id=s.spa_manager_id WHERE s.id=?", Long.class, spa));
        assertEquals("Spa_MANAGER", jdbc.queryForObject("SELECT r.role_type FROM app_user u JOIN role r ON r.id=u.role_id WHERE u.id=?", String.class, user));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM user_roles WHERE user_id=? AND role='ROLE_SPA_OWNER'", Long.class, user));
        var claim = jdbc.queryForMap("SELECT * FROM spa_listing_claim WHERE spa_id=? AND user_id=?", spa, user);
        assertEquals("APPROVED", claim.get("status"));
        assertNotNull(claim.get("phone_verified_at"));
        assertEquals("Asha Rao", jdbc.queryForObject("SELECT owner_name FROM spa WHERE id=?", String.class, spa));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM admin_action_log WHERE entity_type='SPA_LISTING_CLAIM' AND entity_id=?",
                Long.class, claim.get("id")));
        assertNotNull(jdbc.queryForObject("SELECT used_at FROM spa_claim_invite WHERE token_hash=?", Object.class, ClaimInviteService.hash(token)));

        // Single use: the same link, even for the same person, is spent.
        mvc.perform(from(post("/api/claim-invites/" + token + "/accept")).with(owner).contentType("application/json").content(accept(token)))
                .andExpect(status().isGone());
        mvc.perform(from(get("/api/public/claim-invites/" + token))).andExpect(jsonPath("$.status").value("USED"))
                .andExpect(jsonPath("$.invitedPhone").doesNotExist());
        // The spa is no longer claimable, so a second invite says so and can't be used.
        String later = issue();
        mvc.perform(from(post("/api/claim-invites/" + later + "/accept")).with(authentication(auth(customer(LISTED.replace("1234", "9999")), "ROLE_USER")))
                .contentType("application/json").content(accept(later))).andExpect(status().isConflict());

        mvc.perform(get("/api/owner/spas/" + spa + "/claim-checklist").with(authentication(auth(user, "ROLE_SPA_OWNER"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.eligible").value(true))
                .andExpect(jsonPath("$.steps.menu").value(false)).andExpect(jsonPath("$.steps.hours").value(false));
        mvc.perform(post("/api/owner/spas/" + spa + "/claim-checklist/hours").with(authentication(auth(user, "ROLE_SPA_OWNER"))))
                .andExpect(status().isOk());
        mvc.perform(post("/api/owner/spas/" + spa + "/claim-checklist/photos").with(authentication(auth(user, "ROLE_SPA_OWNER"))))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/owner/spas/" + spa + "/claim-checklist").with(authentication(auth(user, "ROLE_SPA_OWNER"))))
                .andExpect(jsonPath("$.steps.hours").value(true));

        // An admin can take the spa back and open it for claiming again.
        long claimId = ((Number) claim.get("id")).longValue();
        mvc.perform(post("/api/admin/listing-claims/" + claimId + "/revoke").with(authentication(auth(1, "ROLE_ADMIN")))
                .contentType("application/json").content("{\"reason\":\"Wrong owner\"}")).andExpect(status().isOk());
        assertNull(jdbc.queryForObject("SELECT spa_manager_id FROM spa WHERE id=?", Long.class, spa));
        assertEquals("REVOKED", jdbc.queryForObject("SELECT status FROM spa_listing_claim WHERE id=?", String.class, claimId));
        assertTrue(invites.claimable(spa));
        mvc.perform(get("/api/owner/spas/" + spa + "/claim-checklist").with(authentication(auth(user, "ROLE_SPA_OWNER"))))
                .andExpect(jsonPath("$.eligible").value(false));
    }

    @Test void anotherPhoneOrAnUnverifiedOneLeavesTheClaimForReview() throws Exception {
        for (String phone : new String[]{"+919812300000", null}) {
            jdbc.update("DELETE FROM spa_listing_claim WHERE spa_id=?", spa);
            long user = customer(phone);
            String token = issue();
            mvc.perform(from(post("/api/claim-invites/" + token + "/accept")).with(authentication(auth(user, "ROLE_USER")))
                            .contentType("application/json").content(accept(token)))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PENDING"))
                    .andExpect(jsonPath("$.reason").value("PHONE_MISMATCH"));
            assertNull(jdbc.queryForObject("SELECT spa_manager_id FROM spa WHERE id=?", Long.class, spa));
            var claim = jdbc.queryForMap("SELECT * FROM spa_listing_claim WHERE spa_id=? AND user_id=?", spa, user);
            assertEquals("PENDING", claim.get("status"));
            assertEquals(true, claim.get("existing_inventory"));
            // Holding the link proves the listed phone, so the admin can approve without a callback note.
            assertNotNull(claim.get("phone_verified_at"));
            assertEquals("CUSTOMER", jdbc.queryForObject("SELECT r.role_type FROM app_user u JOIN role r ON r.id=u.role_id WHERE u.id=?", String.class, user));
        }
    }

    @Test void anAdminAccountIsNeverMadeAnOwnerAutomatically() throws Exception {
        long user = customer(LISTED);
        jdbc.update("UPDATE app_user SET role_id=(SELECT id FROM role WHERE role_type='ADMIN') WHERE id=?", user);
        String token = issue();
        mvc.perform(from(post("/api/claim-invites/" + token + "/accept")).with(authentication(auth(user, "ROLE_ADMIN")))
                .contentType("application/json").content(accept(token))).andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.reason").value("ACCOUNT"));
    }

    @Test void expiredRevokedAndOldTermsAreRefused() throws Exception {
        long user = customer(LISTED);
        var owner = authentication(auth(user, "ROLE_USER"));
        String expired = issue();
        jdbc.update("UPDATE spa_claim_invite SET expires_at=UTC_TIMESTAMP(6) - INTERVAL 1 MINUTE WHERE token_hash=?", ClaimInviteService.hash(expired));
        mvc.perform(from(get("/api/public/claim-invites/" + expired))).andExpect(jsonPath("$.status").value("EXPIRED"));
        mvc.perform(from(post("/api/claim-invites/" + expired + "/accept")).with(owner).contentType("application/json").content(accept(expired)))
                .andExpect(status().isGone());
        String revoked = issue();
        jdbc.update("UPDATE spa_claim_invite SET revoked_at=UTC_TIMESTAMP(6) WHERE token_hash=?", ClaimInviteService.hash(revoked));
        mvc.perform(from(post("/api/claim-invites/" + revoked + "/accept")).with(owner).contentType("application/json").content(accept(revoked)))
                .andExpect(status().isGone());
        String good = issue();
        mvc.perform(from(post("/api/claim-invites/" + good + "/accept")).with(owner).contentType("application/json")
                .content("{\"ownerName\":\"Asha\",\"authorised\":true,\"termsVersion\":\"partner-old\"}")).andExpect(status().isConflict());
        mvc.perform(from(post("/api/claim-invites/" + good + "/accept")).with(owner).contentType("application/json")
                .content("{\"ownerName\":\"Asha\",\"authorised\":false,\"termsVersion\":\"" + ListingClaimService.TERMS_VERSION + "\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(from(post("/api/claim-invites/" + good + "/accept")).contentType("application/json").content(accept(good)))
                .andExpect(status().isUnauthorized());
        assertNull(jdbc.queryForObject("SELECT spa_manager_id FROM spa WHERE id=?", Long.class, spa));
    }

    @Test void nothingChangesForASpaThatAlreadyHasAManager() throws Exception {
        long manager = jdbc.queryForObject("SELECT MIN(id) FROM spa_manager", Long.class);
        jdbc.update("UPDATE spa SET spa_manager_id=? WHERE id=?", manager, spa);
        assertFalse(invites.claimable(spa));
        var sent = invites.send(List.of(lead), 1L);
        assertEquals("NOT_CLAIMABLE", sent.get(0).outcome());
        assertNull(invites.fromBookingReply(spa, LISTED, ip));
        verifyNoInteractions(sns);
    }

    @Test void adminInvitesGoToTheListedMobileOnceEveryFewDays() throws Exception {
        var admin = authentication(auth(1, "ROLE_ADMIN"));
        mvc.perform(get("/api/admin/claim-invites/config").with(admin)).andExpect(jsonPath("$.enabled").value(true));
        mvc.perform(post("/api/admin/claim-invites").with(admin).contentType("application/json").content("{\"leadIds\":[" + lead + "]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].outcome").value("SENT"));
        verify(sns).publish(argThat((PublishRequest r) -> r.phoneNumber().equals(LISTED)
                && "1107000000000000001".equals(r.messageAttributes().get("AWS.MM.SMS.TemplateId").stringValue())
                && r.message().contains("/owner/claim/invite/")));
        mvc.perform(post("/api/admin/claim-invites").with(admin).contentType("application/json").content("{\"leadIds\":[" + lead + "]}"))
                .andExpect(jsonPath("$[0].outcome").value("RECENTLY_INVITED"));
        verify(sns, times(1)).publish(any(PublishRequest.class));
        mvc.perform(post("/api/admin/claim-invites").with(authentication(auth(1, "ROLE_SPA_OWNER"))).contentType("application/json")
                .content("{\"leadIds\":[" + lead + "]}")).andExpect(status().isForbidden());
        String tooMany = java.util.stream.LongStream.rangeClosed(1, 51).mapToObj(Long::toString).collect(java.util.stream.Collectors.joining(","));
        mvc.perform(post("/api/admin/claim-invites").with(admin).contentType("application/json").content("{\"leadIds\":[" + tooMany + "]}"))
                .andExpect(status().isBadRequest());

        jdbc.update("UPDATE spa SET phone='+44 20 7946 0000' WHERE id=?", spa);
        jdbc.update("DELETE FROM spa_claim_invite WHERE spa_id=?", spa);
        assertEquals("NO_MOBILE", invites.send(List.of(lead), 1L).get(0).outcome());
    }

    @Test void aFailedTextLeavesNoWorkingLink() {
        when(sns.publish(any(PublishRequest.class))).thenThrow(new RuntimeException("SNS down"));
        assertEquals("FAILED", invites.send(List.of(lead), 1L).get(0).outcome());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM spa_claim_invite WHERE spa_id=? AND revoked_at IS NULL", Long.class, spa));
    }

    @Test void bookingReplyLinksAndLandingPagesAreRateLimited() {
        for (int i = 0; i < ClaimInviteService.MAX_REPLY_LINKS_PER_SPA_PER_DAY; i++)
            assertTrue(invites.fromBookingReply(spa, "+91 98765 01234", ip).startsWith("/owner/claim/invite/"));
        var tooMany = assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> invites.fromBookingReply(spa, "+91 98765 01234", ip));
        assertEquals(429, tooMany.getStatusCode().value());

        String token = issue();
        String other = "10.99." + (IPS.getAndIncrement() % 250) + ".1";
        for (int i = 0; i < ClaimInviteService.MAX_PER_IP; i++) invites.view(token, null, other);
        var blocked = assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> invites.view(token, null, other));
        assertEquals(429, blocked.getStatusCode().value());
    }

    @Test void samePhoneIgnoresFormatting() {
        assertTrue(ClaimInviteService.samePhone("+91 98765 01234", "09876501234"));
        assertFalse(ClaimInviteService.samePhone("+919876501234", "+919876501235"));
        assertFalse(ClaimInviteService.samePhone(null, "+919876501234"));
    }
}
