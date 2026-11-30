package com.nirvana.application.controller;

import com.nirvana.application.model.NotificationLog;
import com.nirvana.application.model.enums.NotificationChannel;
import com.nirvana.application.model.enums.NotificationStatus;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.core.env.Environment;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * Is each outside service set up, and is it working? "Set up" reads the settings (never their
 * values); "working" is the last day of deliveries recorded in the notification log.
 */
@RestController
@RequestMapping("/api/admin/integrations")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.admin()")
public class AdminIntegrationsController {

    private final Environment env;
    private final EntityManager em;

    /** OK: set up and nothing failing; WARNING: set up but failures in the last day; OFF: not set up. */
    public record Integration(String key, String name, String purpose, String state, String detail,
                              long sent24h, long failed24h, OffsetDateTime lastSuccess) {}

    private boolean set(String... keys) {
        for (String k : keys) {
            String v = env.getProperty(k);
            if (v == null || v.isBlank()) return false;
        }
        return true;
    }

    private boolean on(String key) {
        return "true".equalsIgnoreCase(env.getProperty(key, "false").strip());
    }

    record Stats(long sent, long failed, OffsetDateTime last) {}

    private Map<NotificationChannel, Stats> deliveries() {
        OffsetDateTime since = OffsetDateTime.now().minusHours(24);
        Map<NotificationChannel, long[]> counts = new EnumMap<>(NotificationChannel.class);
        for (Object[] r : em.createQuery("""
                select n.channel, n.status, count(n) from NotificationLog n where n.createdAt >= :since group by n.channel, n.status""",
                Object[].class).setParameter("since", since).getResultList()) {
            long[] c = counts.computeIfAbsent((NotificationChannel) r[0], k -> new long[2]);
            if (r[1] == NotificationStatus.SENT) c[0] += ((Number) r[2]).longValue();
            if (r[1] == NotificationStatus.FAILED) c[1] += ((Number) r[2]).longValue();
        }
        Map<NotificationChannel, Stats> out = new EnumMap<>(NotificationChannel.class);
        for (NotificationChannel ch : NotificationChannel.values()) {
            long[] c = counts.getOrDefault(ch, new long[2]);
            OffsetDateTime last = em.createQuery("select max(n.sentAt) from NotificationLog n where n.channel = :c and n.status = :s",
                    OffsetDateTime.class).setParameter("c", ch).setParameter("s", NotificationStatus.SENT).getSingleResult();
            out.put(ch, new Stats(c[0], c[1], last));
        }
        return out;
    }

    private static String state(boolean configured, Stats s) {
        if (!configured) return "OFF";
        return s != null && s.failed() > 0 ? "WARNING" : "OK";
    }

    @GetMapping
    @Transactional(readOnly = true)
    public List<Integration> integrations() {
        var d = deliveries();
        List<Integration> out = new ArrayList<>();

        boolean razorpay = on("payments.razorpay.enabled") && set("payments.razorpay.key-id", "payments.razorpay.key-secret");
        boolean webhook = set("payments.razorpay.webhook-secret");
        OffsetDateTime lastPaid = em.createQuery("select max(p.capturedAt) from Payment p where upper(p.gateway) = 'RAZORPAY'", OffsetDateTime.class)
                .getSingleResult();
        out.add(new Integration("razorpay", "Razorpay", "Online payments and refunds",
                !razorpay ? "OFF" : webhook ? "OK" : "WARNING",
                !razorpay ? "Payment keys not set, so guests can only pay at the spa."
                        : webhook ? "Keys and webhook secret set." : "Keys set, but no webhook secret: late payment updates are missed.",
                0, 0, lastPaid));

        boolean sendgrid = on("notifications.sendgrid.enabled") && set("notifications.sendgrid.api-key");
        boolean smtp = set("spring.mail.host");
        Stats mail = d.get(NotificationChannel.EMAIL);
        out.add(new Integration("email", sendgrid ? "SendGrid email" : "Email (SMTP)", "Booking emails, reminders, review requests",
                state(sendgrid || smtp, mail),
                sendgrid ? "Sending through SendGrid." : smtp ? "Sending through the configured mail server." : "No email service set up: guests get no emails.",
                mail.sent(), mail.failed(), mail.last()));

        String smsProvider = env.getProperty("sms.provider", "AWS_SNS");
        boolean sms = on("sms.enabled") && (!"TWOFACTOR".equalsIgnoreCase(smsProvider) || set("sms.twofactor.api-key"));
        Stats text = d.get(NotificationChannel.SMS);
        out.add(new Integration("sms", "SMS (" + smsProvider + ")", "Sign-in codes and spa booking alerts", state(sms, text),
                sms ? "Texts are on." : "Texts are off: sign-in codes by text won't arrive.", text.sent(), text.failed(), text.last()));

        boolean whatsapp = set("spa-alerts.whatsapp.phone-number-id", "spa-alerts.whatsapp.access-token");
        Stats wa = d.get(NotificationChannel.WHATSAPP);
        out.add(new Integration("whatsapp", "WhatsApp Cloud API", "Booking alerts to spas and guests", state(whatsapp, wa),
                whatsapp ? "Set up; spa alerts use " + env.getProperty("spa-alerts.channel", "SMS") + "." : "Not set up: alerts go by SMS only.",
                wa.sent(), wa.failed(), wa.last()));

        out.add(new Integration("scrapedo", "scrape.do", "Collects spa reviews and new spa leads from Google Maps",
                set("scrapedo.token") ? "OK" : "OFF",
                set("scrapedo.token") ? "Token set." : "No token: the Google data collector can't run.", 0, 0, null));
        out.add(new Integration("google", "Google Places", "Spa photos, reviews and city imports",
                set("google.places.api-key") ? "OK" : "OFF",
                set("google.places.api-key") ? "API key set." : "No API key: Google photos and imports don't load.", 0, 0, null));

        out.add(new Integration("firebase", "Firebase", "Google sign-in and email links",
                set("firebase.project-id", "firebase.web-api-key") ? "OK" : "OFF",
                set("firebase.project-id", "firebase.web-api-key") ? "Project set." : "Not set up: Google sign-in and email links are off.",
                0, 0, null));
        return out;
    }
}
