package com.nirvana.application.controller;

import com.nirvana.application.config.EmailProperties;
import com.nirvana.application.otp.sender.EmailSender;
import com.nirvana.application.security.SecurityUtils;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

/**
 * The public Contact us form. Every message is stored first, so nothing is lost while email is off;
 * the team is emailed only when email delivery is configured. Staff read and close messages in Staff.
 */
@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
@Slf4j
public class ContactMessageController {
    /** Messages one IP address may send in an hour, on top of the per-minute request limit. */
    static final int MAX_PER_HOUR = 5;
    private static final int PAGE_SIZE = 40;

    private final JdbcTemplate db;
    private final EmailSender email;
    private final EmailProperties emailProperties;

    @Value("${contact.team-email:contact@nirvana-spa.in}")
    String teamEmail;

    public enum Topic { GENERAL, PRIVACY, PARTNERSHIP, BOOKING, OTHER }
    public enum State { OPEN, HANDLED }

    public record NewMessage(
            @NotBlank @Size(max = 120) String name,
            @NotBlank @Email @Size(max = 320) String email,
            @Size(max = 30) @Pattern(regexp = "^$|^[0-9+()\\-\\s]{6,30}$", message = "Enter a valid phone number") String phone,
            @NotNull Topic topic,
            @NotBlank @Size(min = 10, max = 4000) String message,
            @AssertTrue(message = "Please agree so we can use your details to reply") boolean consent,
            // Hidden from people; a bot that fills every field fills this one too.
            @Size(max = 500) String website) {}

    public record Received(boolean received) {}

    @PostMapping("/public/contact/messages")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Received send(@Valid @RequestBody NewMessage input, HttpServletRequest http) {
        // Answer a filled honeypot exactly like a real message, so the bot learns nothing.
        if (input.website() != null && !input.website().isBlank()) {
            log.info("event=contact.message.honeypot");
            return new Received(true);
        }
        String ipHash = sha256(String.valueOf(http.getRemoteAddr()));
        Integer recent = db.queryForObject("""
                SELECT COUNT(*) FROM contact_message
                WHERE ip_hash=? AND created_at > TIMESTAMPADD(HOUR, -1, UTC_TIMESTAMP(6))
                """, Integer.class, ipHash);
        if (recent != null && recent >= MAX_PER_HOUR)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "You have sent several messages already. Please wait an hour or email us directly.");

        String phone = input.phone() == null || input.phone().isBlank() ? null : input.phone().trim();
        String agent = http.getHeader("User-Agent");
        if (agent != null && agent.length() > 255) agent = agent.substring(0, 255);
        db.update("""
                INSERT INTO contact_message(name,email,phone,topic,message,consent_at,ip_hash,user_agent,created_at)
                VALUES (?,?,?,?,?,UTC_TIMESTAMP(6),?,?,UTC_TIMESTAMP(6))
                """, input.name().trim(), input.email().trim(), phone, input.topic().name(), input.message().trim(), ipHash, agent);
        long id = db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        notifyTeam(id, input, phone);
        return new Received(true);
    }

    private void notifyTeam(long id, NewMessage input, String phone) {
        if (!emailProperties.isEnabled() || teamEmail == null || teamEmail.isBlank()) return;
        String subject = "Contact form: " + label(input.topic()) + " from " + oneLine(input.name());
        String body = """
                A new message arrived through the Contact us form (#%d).

                Topic: %s
                Name: %s
                Email: %s
                Phone: %s

                %s

                Reply to the sender at the email address above, then mark it handled in Staff > Contact messages.
                """.formatted(id, label(input.topic()), oneLine(input.name()), oneLine(input.email()),
                phone == null ? "not given" : phone, input.message().trim());
        try {
            email.sendOtpEmail(teamEmail, subject, body);
            db.update("UPDATE contact_message SET notified_at=UTC_TIMESTAMP(6) WHERE id=?", id);
        } catch (RuntimeException e) {
            // The message is already stored; staff still see it in the admin screen.
            log.error("event=contact.message.email_failed id={} errorType={}", id, e.getClass().getSimpleName());
        }
    }

    @GetMapping("/admin/contact-messages")
    @PreAuthorize("@staffAccess.support()")
    public List<Map<String, Object>> list(@RequestParam(defaultValue = "OPEN") State state,
                                          @RequestParam(defaultValue = "0") int page) {
        if (page < 0 || page > 100000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid page");
        return db.queryForList("""
                SELECT m.id,m.name,m.email,m.phone,m.topic,m.message,m.created_at AS createdAt,
                       m.notified_at IS NOT NULL AS emailed,m.handled_at AS handledAt,u.name AS handledBy
                FROM contact_message m LEFT JOIN app_user u ON u.id=m.handled_by
                WHERE (m.handled_at IS NULL) = ?
                ORDER BY m.created_at DESC, m.id DESC LIMIT ? OFFSET ?
                """, state == State.OPEN, PAGE_SIZE, page * PAGE_SIZE);
    }

    @GetMapping("/admin/contact-messages/open-count")
    @PreAuthorize("@staffAccess.support()")
    public int openCount() {
        return db.queryForObject("SELECT COUNT(*) FROM contact_message WHERE handled_at IS NULL", Integer.class);
    }

    @PutMapping("/admin/contact-messages/{id}/handled")
    @PreAuthorize("@staffAccess.support()")
    public void handled(@PathVariable long id, @RequestParam(defaultValue = "true") boolean handled) {
        if (db.queryForList("SELECT id FROM contact_message WHERE id=?", Long.class, id).isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Message not found");
        if (handled)
            db.update("UPDATE contact_message SET handled_at=UTC_TIMESTAMP(6),handled_by=? WHERE id=? AND handled_at IS NULL",
                    SecurityUtils.getCurrentUserId(), id);
        else
            db.update("UPDATE contact_message SET handled_at=NULL,handled_by=NULL WHERE id=?", id);
    }

    static String label(Topic topic) {
        return switch (topic) {
            case GENERAL -> "General enquiry";
            case PRIVACY -> "Privacy";
            case PARTNERSHIP -> "Partnership / list your spa";
            case BOOKING -> "Booking help";
            case OTHER -> "Other";
        };
    }

    /** Keeps sender text out of mail headers. */
    private static String oneLine(String value) {
        return value.replaceAll("[\\r\\n\\t]+", " ").trim();
    }

    private static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
