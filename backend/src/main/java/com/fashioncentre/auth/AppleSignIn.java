package com.fashioncentre.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.net.URI;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.interfaces.ECPrivateKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;

@Component
class AppleSignIn {
    private static final String ISSUER = "https://appleid.apple.com";
    private static final ObjectMapper JSON = new ObjectMapper();

    private final String servicesId;
    private final String teamId;
    private final String keyId;
    private final ECPrivateKey privateKey;
    private final JwtDecoder tokens;

    AppleSignIn(@Value("${auth.apple-services-id:}") String servicesId,
                @Value("${auth.apple-team-id:}") String teamId,
                @Value("${auth.apple-key-id:}") String keyId,
                @Value("${auth.apple-private-key:}") String pem) {
        this.servicesId = servicesId;
        this.teamId = teamId;
        this.keyId = keyId;
        this.privateKey = pem.isBlank() ? null : parseKey(pem);
        this.tokens = NimbusJwtDecoder.withJwkSetUri(ISSUER + "/auth/keys").build();
    }

    boolean ready(String origin) {
        return origin.startsWith("https://") && !servicesId.isBlank() && !teamId.isBlank()
                && !keyId.isBlank() && privateKey != null;
    }

    URI authorization(String callback, String state, String binding) {
        return URI.create(ISSUER + "/auth/authorize?client_id=" + SignInProviders.encode(servicesId)
                + "&state=" + state + "&redirect_uri=" + SignInProviders.encode(callback)
                + "&response_type=code&response_mode=form_post&scope=name%20email&nonce=" + nonce(binding));
    }

    SignInProviders.Identity exchange(RestClient http, String code, String user, String binding, String callback) {
        var form = new LinkedMultiValueMap<String, String>();
        form.set("grant_type", "authorization_code");
        form.set("code", code);
        form.set("client_id", servicesId);
        form.set("client_secret", clientSecret());
        form.set("redirect_uri", callback);
        JsonNode grant = http.post().uri(ISSUER + "/auth/token").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(form).retrieve().body(JsonNode.class);
        if (grant == null || !grant.path("id_token").isTextual()) throw new IllegalArgumentException("Missing ID token");

        Jwt jwt = tokens.decode(grant.get("id_token").textValue());
        String subject = jwt.getSubject();
        if (!ISSUER.equals(jwt.getClaimAsString("iss"))
                || jwt.getExpiresAt() == null || !jwt.getExpiresAt().isAfter(Instant.now())
                || jwt.getAudience() == null || !jwt.getAudience().contains(servicesId)
                || !nonce(binding).equals(jwt.getClaimAsString("nonce"))
                || subject == null || subject.isBlank() || subject.length() > 255) {
            throw new IllegalArgumentException("Invalid Apple identity");
        }
        Object verified = jwt.getClaims().get("email_verified");
        String email = SignInProviders.verifiedEmail(jwt, Boolean.TRUE.equals(verified) || "true".equals(verified));
        return new SignInProviders.Identity(subject, firstName(user), null, email);
    }

    private static String nonce(String binding) {
        return AuthService.sha256("apple-nonce:" + binding);
    }

    private static String firstName(String user) {
        if (user == null) return null;
        try {
            return SignInProviders.cleanName(JSON.readTree(user).path("name").path("firstName").asText(""));
        } catch (com.fasterxml.jackson.core.JsonProcessingException ignored) {
            return null;
        }
    }

    private static ECPrivateKey parseKey(String pem) {
        try {
            String body = pem.replace("\\n", "\n").replaceAll("-----[A-Z ]+-----", "").replaceAll("\\s", "");
            return (ECPrivateKey) KeyFactory.getInstance("EC")
                    .generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(body)));
        } catch (GeneralSecurityException | IllegalArgumentException error) {
            throw new IllegalStateException("Configure a PKCS#8 EC key for Apple sign-in.", error);
        }
    }

    private String clientSecret() {
        Instant now = Instant.now();
        try {
            var jwt = new SignedJWT(
                    new JWSHeader.Builder(JWSAlgorithm.ES256).keyID(keyId).build(),
                    new JWTClaimsSet.Builder().issuer(teamId).subject(servicesId).audience(ISSUER)
                            .issueTime(Date.from(now)).expirationTime(Date.from(now.plusSeconds(300))).build());
            jwt.sign(new ECDSASigner(privateKey));
            return jwt.serialize();
        } catch (JOSEException error) {
            throw new IllegalStateException("The Apple client secret could not be signed.", error);
        }
    }
}
