package com.nirvana.application;

import com.nirvana.application.auth.controller.CustomerContactController;
import com.nirvana.application.auth.controller.CustomerContactController.*;
import com.nirvana.application.auth.controller.FirebaseGoogleController;
import com.nirvana.application.auth.service.FirebaseEmailLinks;
import com.nirvana.application.config.SmsProperties;
import com.nirvana.application.model.*;
import com.nirvana.application.otp.FirebasePhoneTokens;
import com.nirvana.application.repository.*;
import com.nirvana.application.security.*;
import com.nirvana.application.service.impl.AuthServiceImpl;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.time.OffsetDateTime;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest @Transactional
class CustomerContactTest {
    @Autowired CustomerContactController contacts;
    @Autowired FirebaseGoogleController google;
    @Autowired AuthServiceImpl auth;
    @Autowired UserRepository users;
    @Autowired RefreshTokenService tokens;
    @Autowired RefreshTokenRepository sessions;
    @Autowired JdbcTemplate db;
    @MockitoBean FirebasePhoneTokens firebase;
    @MockitoBean FirebaseEmailLinks links;
    @MockitoBean SmsProperties sms;
    User user;
    RefreshToken session;
    String address() { return UUID.randomUUID() + "@example.test"; }
    @BeforeEach void setup() {
        user = auth.createGoogleCustomer(address());
        session = tokens.issue(user, null, null, null);
        sign(session);
        when(sms.phoneCodesAvailable()).thenReturn(true);
        when(sms.isFirebase()).thenReturn(true);
    }
    @AfterEach void clear() { SecurityContextHolder.clearContext(); }
    void sign(RefreshToken s) {
        var p = new UserPrincipal(user.getId(),user.getUsername(),user.getEmail(),"",true,null,s.getSessionFamily());
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(p,null,p.getAuthorities()));
    }
    @Test void emailChangesOnlyAfterProofOnOriginalAccount() {
        var before = user.getEmail();
        var after = address();
        var challenge = contacts.start(new Start(Channel.EMAIL,after,null));
        assertEquals(before, user.getEmail());
        when(links.redeem(after,"valid")).thenReturn(after);
        contacts.verify(UUID.fromString(challenge.requestId()),new Proof("valid",null,after));
        assertEquals(user.getId(), users.findByEmail(after).orElseThrow().getId());
        assertTrue(user.getEmailVerified());
        assertTrue(users.findByEmail(before).isEmpty());
        assertThrows(ResponseStatusException.class, () -> contacts.verify(UUID.fromString(challenge.requestId()),new Proof("valid",null,after)));
    }
    @Test void anotherSessionCannotFinishEmailChange() {
        var target = address();
        var request = contacts.start(new Start(Channel.EMAIL,target,null));
        sign(tokens.issue(user,null,null,null));
        assertThrows(ResponseStatusException.class, () -> contacts.verify(UUID.fromString(request.requestId()),new Proof("valid",null,target)));
        verifyNoInteractions(links);
    }
    @Test void phoneProofMustMatchAndClearsOldWhatsappConsent() {
        String number = "+919000200222";
        user.setPhone("+919000200223");
        user.setWhatsappUpdatesAt(OffsetDateTime.now());
        var request = contacts.start(new Start(Channel.PHONE,null,number));
        when(firebase.verifiedPhone("correct")).thenReturn(number);
        assertThrows(ResponseStatusException.class, () -> contacts.verify(UUID.fromString(request.requestId()),new Proof(null,"wrong",null)));
        assertEquals("+919000200223",user.getPhone());
        contacts.verify(UUID.fromString(request.requestId()),new Proof(null,"correct",null));
        assertEquals(number,user.getPhone());
        assertTrue(user.getPhoneVerified());
        assertNull(user.getWhatsappUpdatesAt());
    }
    @Test void anotherCustomersContactRemainsTheirs() {
        var other = auth.createGoogleCustomer(address());
        other.setPhone("+919000200224");
        users.saveAndFlush(other);
        var error = assertThrows(ResponseStatusException.class, () -> contacts.start(new Start(Channel.PHONE,null,other.getPhone())));
        assertEquals(409,error.getStatusCode().value());
        assertEquals(other.getId(), users.findByPhone(other.getPhone()).orElseThrow().getId());
    }
    @Test void refreshCannotTurnAnOldLoginIntoRecentAuthentication() {
        session.setAuthenticatedAt(OffsetDateTime.now().minusHours(1));
        sign(tokens.rotate(session.getToken(),null));
        assertEquals(428,assertThrows(ResponseStatusException.class, () -> contacts.start(new Start(Channel.EMAIL,address(),null))).getStatusCode().value());
    }
    @Test void privilegedAccountCannotStartCustomerFlow() {
        user.getRoles().add(Roles.PLATFORM_ADMIN);
        assertEquals(403,assertThrows(ResponseStatusException.class, () -> contacts.start(new Start(Channel.EMAIL,address(),null))).getStatusCode().value());
    }
    @Test void signedInGoogleCustomerCanAdoptLinkedEmail() {
        String email = address();
        db.update("INSERT INTO customer_google_identity(user_id,project_id,firebase_uid,google_email) VALUES(?,?,?,?)",user.getId(),"project","uid",email);
        when(firebase.verifiedGoogle("current")).thenReturn(new FirebasePhoneTokens.GoogleIdentity("project","uid",email));
        var login = google.signIn(new FirebaseGoogleController.SignIn("current",false));
        sign(sessions.findByToken(login.getRefreshToken()).orElseThrow());
        contacts.google(new Google(null));
        assertEquals(user.getId(),users.findByEmail(email).orElseThrow().getId());
    }
    @Test void googleEmailAloneCannotSubstituteForLinkedIdentity() {
        String email = address();
        db.update("INSERT INTO customer_google_identity(user_id,project_id,firebase_uid,google_email) VALUES(?,?,?,?)",user.getId(),"project","uid",email);
        when(firebase.verifiedGoogle("other")).thenReturn(new FirebasePhoneTokens.GoogleIdentity("project","different",email));
        assertEquals(403,assertThrows(ResponseStatusException.class, () -> contacts.google(new Google("other"))).getStatusCode().value());
    }
}
