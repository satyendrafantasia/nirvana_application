package com.nirvana.application;

import com.nirvana.application.auth.controller.FirebaseEmailLinkController;
import com.nirvana.application.auth.controller.FirebaseEmailLinkController.Proof;
import com.nirvana.application.auth.dto.CompleteRegistrationRequest;
import com.nirvana.application.auth.service.FirebaseEmailLinks;
import com.nirvana.application.auth.service.RegistrationService;
import com.nirvana.application.repository.UserRepository;
import com.nirvana.application.auth.controller.FirebaseGoogleController;
import com.nirvana.application.otp.FirebasePhoneTokens;
import com.nirvana.application.repository.RefreshTokenRepository;
import com.nirvana.application.security.RefreshTokenService;
import com.nirvana.application.security.UserDetailsServiceImpl;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest @Transactional
class FirebaseEmailAccountTest {
    @Autowired FirebaseEmailLinkController controller;
    @Autowired RegistrationService registration;
    @Autowired UserRepository users;
    @MockitoBean FirebaseEmailLinks firebase;
    @MockitoBean FirebasePhoneTokens googleTokens;
    @Autowired FirebaseGoogleController google;
    @Autowired RefreshTokenRepository sessions;
    @Autowired RefreshTokenService refresh;
    @Autowired UserDetailsServiceImpl principals;

    @org.junit.jupiter.api.AfterEach void clearPrincipal() { SecurityContextHolder.clearContext(); }

    private void useSession(String token) {
        var session = sessions.findByToken(token).orElseThrow();
        var principal = principals.loadSessionUser(session.getUser().getId(), null, false, session.getSessionFamily());
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities()));
    }

    @Test void registrationAndLaterEmailLinkLoginShareOneAccount() {
        String email = "firebase-link@example.test";
        when(firebase.redeem(eq(email), anyString())).thenReturn(email);
        var form = new CompleteRegistrationRequest();
        form.setRegistrationToken(controller.register(new Proof(email,"register-link")).getRegistrationToken());
        form.setPassword("EmailLinkTest123!");
        form.setFullName("Email Link Customer");
        form.setAcceptPrivacyPolicy(true);
        var registered = registration.completeRegistration(form);
        useSession(registered.getRefreshToken());
        assertTrue(google.status().recentEmailLink());
        long before = users.count();
        var session = controller.login(new Proof(email,"login-link"));
        assertEquals(registered.getUser().getId(), session.getUserId());
        assertNotNull(session.getAccessToken());
        assertEquals(before, users.count());
        assertTrue(users.findByEmail(email).orElseThrow().getEmailVerified());
        useSession(session.getRefreshToken());
        assertTrue(google.status().recentEmailLink());
        var account = users.findByEmail(email).orElseThrow();
        var separate = refresh.issue(account, null, null, null);
        useSession(separate.getToken());
        assertFalse(google.status().recentEmailLink());
        var connect = new FirebaseGoogleController.Connect("google-token", null);
        when(googleTokens.verifiedGoogle("google-token")).thenReturn(
                new FirebasePhoneTokens.GoogleIdentity("project", "google-id", "chosen@example.test"));
        assertEquals(428, assertThrows(ResponseStatusException.class, () -> google.connect(connect)).getStatusCode().value());
        assertThrows(ResponseStatusException.class, () -> google.verifyEmail(new Proof("other@example.test","link")));
        verify(firebase, never()).redeem("other@example.test","link");
        google.verifyEmail(new Proof(email,"fresh-link"));
        assertTrue(google.status().recentEmailLink());
        separate.recordEmailLink(email, OffsetDateTime.now().minusMinutes(11));
        assertFalse(google.status().recentEmailLink());
        assertThrows(ResponseStatusException.class, () -> google.connect(connect));
        google.verifyEmail(new Proof(email,"second-link"));
        useSession(refresh.rotate(separate.getToken(), null).getToken());
        assertTrue(google.status().recentEmailLink());
        google.connect(connect);
        assertFalse(google.status().recentEmailLink());
        assertEquals(account.getId(), google.signIn(new FirebaseGoogleController.SignIn("google-token", false)).getUserId());
        assertEquals(before, users.count());
    }

    @Test void loginCannotSilentlyRegisterAnUnknownEmail() {
        when(firebase.redeem("missing@example.test","login-link")).thenReturn("missing@example.test");
        assertThrows(ResponseStatusException.class, () -> controller.login(new Proof("missing@example.test","login-link")));
        assertFalse(users.existsByEmail("missing@example.test"));
    }
}
