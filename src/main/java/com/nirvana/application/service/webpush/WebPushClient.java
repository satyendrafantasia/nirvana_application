package com.nirvana.application.service.webpush;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.PrivateKey;
import java.time.Duration;
import java.time.Instant;

/**
 * Delivers one encrypted message to a browser's push service (Google, Mozilla, Apple, Microsoft).
 * VAPID keys come from the environment: WEB_PUSH_VAPID_PUBLIC_KEY and WEB_PUSH_VAPID_PRIVATE_KEY,
 * base64url, as printed by {@code npx web-push generate-vapid-keys}.
 */
@Component
public class WebPushClient {
    public enum Outcome { DELIVERED, GONE, FAILED }

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private final String publicKey;
    private final String subject;
    private final byte[] publicKeyBytes;
    private final PrivateKey privateKey;

    public WebPushClient(@Value("${web-push.vapid.public-key:}") String publicKey,
                         @Value("${web-push.vapid.private-key:}") String privateKey,
                         @Value("${web-push.vapid.subject:https://nirvana-spa.in}") String subject) {
        this.publicKey = publicKey == null ? "" : publicKey.trim();
        this.subject = subject;
        byte[] pub = null;
        PrivateKey priv = null;
        if (!this.publicKey.isEmpty() && privateKey != null && !privateKey.isBlank()) {
            pub = WebPushCrypto.decodeBase64Url(this.publicKey);
            WebPushCrypto.publicKey(pub); // fail at start-up on a malformed key, not at the first booking
            priv = WebPushCrypto.privateKey(WebPushCrypto.decodeBase64Url(privateKey));
        }
        this.publicKeyBytes = pub;
        this.privateKey = priv;
    }

    public boolean configured() { return privateKey != null; }

    /** The application server key browsers subscribe with; empty when push is not set up. */
    public String publicKey() { return configured() ? publicKey : ""; }

    public Outcome send(String endpoint, String p256dh, String auth, String payload, Duration ttl, String urgency) {
        if (!configured()) throw new IllegalStateException("Web push is not configured");
        URI uri = URI.create(endpoint);
        byte[] body = WebPushCrypto.encrypt(payload.getBytes(StandardCharsets.UTF_8),
                WebPushCrypto.decodeBase64Url(p256dh), WebPushCrypto.decodeBase64Url(auth));
        String audience = uri.getScheme() + "://" + uri.getRawAuthority();
        var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(8))
                .header("Authorization", WebPushCrypto.vapidAuthorization(audience, subject, privateKey, publicKeyBytes,
                        Instant.now().getEpochSecond()))
                .header("Content-Encoding", "aes128gcm")
                .header("Content-Type", "application/octet-stream")
                .header("TTL", Long.toString(ttl.toSeconds()))
                .header("Urgency", urgency)
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        try {
            int status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status == 404 || status == 410) return Outcome.GONE;
            return status >= 200 && status < 300 ? Outcome.DELIVERED : Outcome.FAILED;
        } catch (IOException e) {
            return Outcome.FAILED;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Outcome.FAILED;
        }
    }
}
