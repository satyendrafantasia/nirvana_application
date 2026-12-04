package com.nirvana.application.service.webpush;

import com.nirvana.application.service.StaffWebPush;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;

class WebPushCryptoTest {
    private static byte[] b(String s) { return WebPushCrypto.decodeBase64Url(s); }

    /** The worked example in RFC 8291, appendix A. */
    @Test void encryptsTheRfc8291Example() {
        byte[] uaPublic = b("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4");
        var sender = new KeyPair(
                WebPushCrypto.publicKey(b("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8")),
                WebPushCrypto.privateKey(b("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")));
        byte[] out = WebPushCrypto.encrypt("When I grow up, I want to be a watermelon".getBytes(StandardCharsets.UTF_8),
                uaPublic, b("BTBZMqHH6r4Tts7J_aSIgg"), sender, b("DGv6ra1nlYgDCS1FRnbzlw"));
        assertEquals("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
                WebPushCrypto.base64Url(out));
    }

    @Test void vapidTokenIsSignedForThePushServiceOrigin() throws Exception {
        KeyPair vapid = WebPushCrypto.newKeyPair();
        byte[] pub = WebPushCrypto.uncompressed((ECPublicKey) vapid.getPublic());
        String header = WebPushCrypto.vapidAuthorization("https://fcm.googleapis.com", "https://nirvana-spa.in", vapid.getPrivate(), pub, 1_000);
        assertTrue(header.startsWith("vapid t="));
        assertTrue(header.endsWith(", k=" + WebPushCrypto.base64Url(pub)));
        String jwt = header.substring("vapid t=".length(), header.indexOf(", k="));
        String[] parts = jwt.split("[.]");
        String claims = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
        assertEquals("{\"aud\":\"https://fcm.googleapis.com\",\"exp\":44200,\"sub\":\"https://nirvana-spa.in\"}", claims);
        var verify = Signature.getInstance("SHA256withECDSAinP1363Format");
        verify.initVerify(WebPushCrypto.publicKey(pub));
        verify.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        assertTrue(verify.verify(Base64.getUrlDecoder().decode(parts[2])));
    }

    @Test void privateKeyRoundTripsThroughItsRawForm() {
        var pair = WebPushCrypto.newKeyPair();
        byte[] scalar = ((java.security.interfaces.ECPrivateKey) pair.getPrivate()).getS().toByteArray();
        byte[] raw = new byte[32];
        int n = Math.min(32, scalar.length);
        System.arraycopy(scalar, scalar.length - n, raw, 32 - n, n);
        assertNotNull(WebPushCrypto.privateKey(raw));
        assertThrows(IllegalArgumentException.class, () -> WebPushCrypto.publicKey(new byte[65]));
    }

    @Test void onlyBrowserPushServicesAreAccepted() {
        assertTrue(StaffWebPush.allowedEndpoint("https://fcm.googleapis.com/fcm/send/abc"));
        assertTrue(StaffWebPush.allowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"));
        assertTrue(StaffWebPush.allowedEndpoint("https://web.push.apple.com/QGx"));
        assertTrue(StaffWebPush.allowedEndpoint("https://wns2-pn1p.notify.windows.com/w/?token=abc"));
        assertFalse(StaffWebPush.allowedEndpoint("http://fcm.googleapis.com/fcm/send/abc"));
        assertFalse(StaffWebPush.allowedEndpoint("https://fcm.googleapis.com.evil.test/x"));
        assertFalse(StaffWebPush.allowedEndpoint("https://169.254.169.254/latest/meta-data"));
        assertFalse(StaffWebPush.allowedEndpoint("https://fcm.googleapis.com:8443/x"));
        assertFalse(StaffWebPush.allowedEndpoint("not a url"));
    }
}
