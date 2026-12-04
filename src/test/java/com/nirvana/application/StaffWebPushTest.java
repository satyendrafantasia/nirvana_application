package com.nirvana.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.model.Booking;
import com.nirvana.application.model.enums.BookingStatus;
import com.nirvana.application.security.UserPrincipal;
import com.nirvana.application.service.NotificationSchedulingService;
import com.nirvana.application.service.StaffWebPush;
import com.nirvana.application.service.webpush.WebPushClient;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Browser notifications for owners and desk staff: who may subscribe, and who hears about each booking. */
@SpringBootTest @AutoConfigureMockMvc @Transactional
class StaffWebPushTest {
    static final String P256DH = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    static final String AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
    static final String OWNER_DEVICE = "https://fcm.googleapis.com/fcm/send/owner-device";
    static final String DESK_DEVICE = "https://updates.push.services.mozilla.com/wpush/v2/desk-device";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired EntityManager em;
    @Autowired ObjectMapper json;
    @Autowired StaffWebPush push;
    @Autowired NotificationSchedulingService notifications;
    @MockitoBean WebPushClient client;

    long spa = 1, owner, desk, outsider;

    @BeforeEach void setUp() {
        when(client.configured()).thenReturn(true);
        when(client.publicKey()).thenReturn("BVAPID");
        when(client.send(anyString(), anyString(), anyString(), anyString(), any(), anyString()))
                .thenReturn(WebPushClient.Outcome.DELIVERED);
        owner = db.queryForObject("SELECT m.user_id FROM spa s JOIN spa_manager m ON m.id=s.spa_manager_id WHERE s.id=?", Long.class, spa);
        var others = db.queryForList("""
                SELECT u.id FROM app_user u WHERE u.id<>? AND NOT EXISTS (SELECT 1 FROM spa_manager m WHERE m.user_id=u.id)
                  AND NOT EXISTS (SELECT 1 FROM spa_desk_staff d WHERE d.user_id=u.id) ORDER BY u.id LIMIT 2
                """, Long.class, owner);
        desk = others.get(0);
        outsider = others.get(1);
        db.update("INSERT INTO spa_desk_staff(spa_id,user_id,added_by,added_at) VALUES(?,?,?,UTC_TIMESTAMP(6))", spa, desk, owner);
    }

    private UsernamePasswordAuthenticationToken as(long user, String role) {
        var p = new UserPrincipal(user, "u" + user, "u" + user + "@example.test", "", true, List.of(new SimpleGrantedAuthority(role)));
        return new UsernamePasswordAuthenticationToken(p, null, p.getAuthorities());
    }

    private byte[] subscription(String endpoint) throws Exception {
        return json.writeValueAsBytes(Map.of("endpoint", endpoint, "keys", Map.of("p256dh", P256DH, "auth", AUTH)));
    }

    private void subscribe(long user, String role, String endpoint) throws Exception {
        mvc.perform(put("/api/owner/web-push/spas/" + spa + "/subscription").contentType("application/json")
                .header("User-Agent", "Test browser").content(subscription(endpoint)).with(authentication(as(user, role))))
                .andExpect(status().isOk());
    }

    private int jobs(Booking b, String event) {
        return db.queryForObject("SELECT COUNT(*) FROM booking_alert_job WHERE booking_id=? AND event_kind=? AND audience='STAFF_WEBPUSH'",
                Integer.class, b.getId(), event);
    }

    @Test void ownerAndDeskStaffSubscribeAndSeeTheirDeviceState() throws Exception {
        subscribe(owner, "ROLE_SPA_OWNER", OWNER_DEVICE);
        subscribe(desk, "ROLE_SPA_STAFF", DESK_DEVICE);
        subscribe(owner, "ROLE_SPA_OWNER", OWNER_DEVICE); // enabling twice keeps one row
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM staff_push_subscription WHERE user_id=? AND spa_id=?", Integer.class, owner, spa));
        var row = db.queryForMap("SELECT endpoint,p256dh,auth,user_agent,created_at FROM staff_push_subscription WHERE user_id=?", desk);
        assertEquals(DESK_DEVICE, row.get("endpoint"));
        assertEquals(P256DH, row.get("p256dh"));
        assertEquals("Test browser", row.get("user_agent"));
        assertNotNull(row.get("created_at"));

        mvc.perform(post("/api/owner/web-push/spas/" + spa + "/status").contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("endpoint", DESK_DEVICE))).with(authentication(as(desk, "ROLE_SPA_STAFF"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.subscribed").value(true))
                .andExpect(jsonPath("$.configured").value(true)).andExpect(jsonPath("$.publicKey").value("BVAPID"));

        mvc.perform(post("/api/owner/web-push/spas/" + spa + "/unsubscribe").contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("endpoint", DESK_DEVICE))).with(authentication(as(desk, "ROLE_SPA_STAFF"))))
                .andExpect(status().isOk());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM staff_push_subscription WHERE user_id=?", Integer.class, desk));
    }

    @Test void outsidersAndUnknownPushServicesAreRefused() throws Exception {
        mvc.perform(put("/api/owner/web-push/spas/" + spa + "/subscription").contentType("application/json")
                .content(subscription(OWNER_DEVICE)).with(authentication(as(outsider, "ROLE_SPA_OWNER"))))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/owner/web-push/spas/" + spa + "/status").contentType("application/json").content("{}")
                .with(authentication(as(outsider, "ROLE_SPA_STAFF")))).andExpect(status().isForbidden());
        mvc.perform(put("/api/owner/web-push/spas/" + spa + "/subscription").contentType("application/json")
                .content(subscription("https://169.254.169.254/latest")).with(authentication(as(owner, "ROLE_SPA_OWNER"))))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/owner/web-push/spas/" + spa + "/subscription").contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("endpoint", OWNER_DEVICE, "keys", Map.of("p256dh", "bad", "auth", AUTH))))
                .with(authentication(as(owner, "ROLE_SPA_OWNER")))).andExpect(status().isBadRequest());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM staff_push_subscription", Integer.class));
    }

    @Test void testNotificationGoesToThisDeviceOnly() throws Exception {
        subscribe(owner, "ROLE_SPA_OWNER", OWNER_DEVICE);
        subscribe(desk, "ROLE_SPA_STAFF", DESK_DEVICE);
        mvc.perform(post("/api/owner/web-push/spas/" + spa + "/test").contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("endpoint", OWNER_DEVICE))).with(authentication(as(owner, "ROLE_SPA_OWNER"))))
                .andExpect(status().isOk());
        verify(client).send(eq(OWNER_DEVICE), eq(P256DH), eq(AUTH), contains("Test notification"), any(), eq("normal"));
        verify(client, never()).send(eq(DESK_DEVICE), anyString(), anyString(), anyString(), any(), anyString());
        assertNotNull(db.queryForObject("SELECT last_used_at FROM staff_push_subscription WHERE user_id=?", Object.class, owner));
    }

    @Test void expiredDeviceIsRemovedWhenTheTestFails() throws Exception {
        subscribe(owner, "ROLE_SPA_OWNER", OWNER_DEVICE);
        when(client.send(anyString(), anyString(), anyString(), anyString(), any(), anyString())).thenReturn(WebPushClient.Outcome.GONE);
        mvc.perform(post("/api/owner/web-push/spas/" + spa + "/test").contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("endpoint", OWNER_DEVICE))).with(authentication(as(owner, "ROLE_SPA_OWNER"))))
                .andExpect(status().isGone());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM staff_push_subscription", Integer.class));
    }

    @Test void bookingEventsFanOutToEveryCurrentOwnerAndDeskDevice() throws Exception {
        subscribe(owner, "ROLE_SPA_OWNER", OWNER_DEVICE);
        subscribe(desk, "ROLE_SPA_STAFF", DESK_DEVICE);
        // Someone removed from the desk stops hearing about the spa.
        long former = outsider;
        db.update("INSERT INTO spa_desk_staff(spa_id,user_id,added_by,added_at) VALUES(?,?,?,UTC_TIMESTAMP(6))", spa, former, owner);
        subscribe(former, "ROLE_SPA_STAFF", "https://web.push.apple.com/former-device");
        db.update("DELETE FROM spa_desk_staff WHERE spa_id=? AND user_id=?", spa, former);

        Booking b = BookingFixtures.payAtSpa(em, OffsetDateTime.now(ZoneOffset.UTC).plusDays(2), BookingStatus.CONFIRMED);
        notifications.scheduleBookingNotifications(b);
        assertEquals(2, jobs(b, "CONFIRMED"));

        var devices = db.queryForList("""
                SELECT j.device_id FROM booking_alert_job j WHERE j.booking_id=? AND j.audience='STAFF_WEBPUSH' ORDER BY j.device_id
                """, Long.class, b.getId());
        for (long device : devices) assertTrue(push.deliver(device, b, "CONFIRMED"));
        verify(client).send(eq(OWNER_DEVICE), eq(P256DH), eq(AUTH), argThat(p -> p.contains("\"title\":\"New booking\"")
                && p.contains("/owner/bookings?spa=" + spa) && p.contains(b.getBookingReference())), any(), eq("high"));
        verify(client).send(eq(DESK_DEVICE), anyString(), anyString(), contains("New booking"), any(), eq("high"));
        verify(client, never()).send(eq("https://web.push.apple.com/former-device"), anyString(), anyString(), anyString(), any(), anyString());

        b.setStatus(BookingStatus.CANCELLED);
        notifications.bookingCancelled(b);
        assertEquals(2, jobs(b, "CANCELLED"));
    }

    @Test void deskStatusChangesSkipTheDevicesOfWhoeverMadeThem() throws Exception {
        subscribe(owner, "ROLE_SPA_OWNER", OWNER_DEVICE);
        subscribe(desk, "ROLE_SPA_STAFF", DESK_DEVICE);
        Booking b = BookingFixtures.payAtSpa(em, OffsetDateTime.now(ZoneOffset.UTC).plusMinutes(30), BookingStatus.CONFIRMED);
        var context = org.springframework.security.core.context.SecurityContextHolder.getContext();
        context.setAuthentication(as(desk, "ROLE_SPA_STAFF"));
        try {
            b.setStatus(BookingStatus.ARRIVED);
            notifications.bookingStatusChanged(b);
        } finally {
            context.setAuthentication(null);
        }
        var users = db.queryForList("""
                SELECT p.user_id FROM booking_alert_job j JOIN staff_push_subscription p ON p.id=j.device_id
                WHERE j.booking_id=? AND j.event_kind='ARRIVED' AND j.audience='STAFF_WEBPUSH'
                """, Long.class, b.getId());
        assertEquals(List.of(owner), users);
    }

    @Test void goneDeviceIsDroppedAndFailuresAreRetried() throws Exception {
        subscribe(owner, "ROLE_SPA_OWNER", OWNER_DEVICE);
        long device = db.queryForObject("SELECT id FROM staff_push_subscription WHERE user_id=?", Long.class, owner);
        Booking b = BookingFixtures.payAtSpa(em, OffsetDateTime.now(ZoneOffset.UTC).plusDays(1), BookingStatus.CONFIRMED);

        when(client.send(anyString(), anyString(), anyString(), anyString(), any(), anyString())).thenReturn(WebPushClient.Outcome.FAILED);
        assertThrows(IllegalStateException.class, () -> push.deliver(device, b, "CONFIRMED"));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM staff_push_subscription WHERE id=?", Integer.class, device));

        when(client.send(anyString(), anyString(), anyString(), anyString(), any(), anyString())).thenReturn(WebPushClient.Outcome.GONE);
        assertFalse(push.deliver(device, b, "CONFIRMED"));
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM staff_push_subscription WHERE id=?", Integer.class, device));
    }

    @Test void nothingIsQueuedWhenPushIsNotConfigured() throws Exception {
        subscribe(owner, "ROLE_SPA_OWNER", OWNER_DEVICE);
        when(client.configured()).thenReturn(false);
        Booking b = BookingFixtures.payAtSpa(em, OffsetDateTime.now(ZoneOffset.UTC).plusDays(1), BookingStatus.CONFIRMED);
        notifications.scheduleBookingNotifications(b);
        assertEquals(0, jobs(b, "CONFIRMED"));
    }
}
