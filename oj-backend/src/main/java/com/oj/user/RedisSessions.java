package com.oj.user;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.text.ParseException;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.crypto.RSASSAVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.oj.common.Api;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
@Profile("distributed & (gateway | user)")
public class RedisSessions {
    private static final String ISSUER = "oj-user";
    private static final String AUDIENCE = "oj-api";
    private static final Duration LIFETIME = Duration.ofMinutes(30);
    private static final DefaultRedisScript<Long> REVOKE = new DefaultRedisScript<>("""
            if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
            return 0
            """, Long.class);
    private static final DefaultRedisScript<Long> LOGIN_FAILURE = new DefaultRedisScript<>("""
            local count = redis.call('INCR', KEYS[1])
            if count == 1 or count == 5 then redis.call('EXPIRE', KEYS[1], 900) end
            return count
            """, Long.class);
    private final StringRedisTemplate redis;
    private final RSASSAVerifier verifier;
    private final RSASSASigner signer;

    public RedisSessions(StringRedisTemplate redis, Environment env)
            throws IOException, GeneralSecurityException, JOSEException {
        this.redis = redis;
        var keyFactory = KeyFactory.getInstance("RSA");
        byte[] publicBytes = pem(env.getRequiredProperty("OJ_JWT_PUBLIC_KEY_FILE"), "PUBLIC KEY");
        var publicKey = (RSAPublicKey) keyFactory.generatePublic(new X509EncodedKeySpec(publicBytes));
        verifier = new RSASSAVerifier(publicKey);
        signer = env.matchesProfiles("user") ? new RSASSASigner((RSAPrivateKey) keyFactory.generatePrivate(
                new PKCS8EncodedKeySpec(pem(env.getRequiredProperty("OJ_JWT_PRIVATE_KEY_FILE"), "PRIVATE KEY"))))
                : null;
    }

    String issue(long id, String role) {
        String jti = UUID.randomUUID().toString();
        Instant expires = Instant.now().plus(LIFETIME).truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        var claims = new JWTClaimsSet.Builder().issuer(ISSUER).audience(AUDIENCE)
                .subject(Long.toString(id)).jwtID(jti).expirationTime(Date.from(expires)).build();
        var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.RS256), claims);
        try {
            jwt.sign(signer);
        } catch (JOSEException exception) {
            throw new IllegalStateException("Cannot sign session JWT", exception);
        }
        accessRedis(() -> {
            redis.opsForValue().set(key(id), jti + ":" + role, Duration.between(Instant.now(), expires));
            return null;
        });
        return jwt.serialize();
    }

    public Identity authenticate(String authorization) {
        var claims = verified(authorization);
        String value = accessRedis(() -> redis.opsForValue().get(key(claims.id())));
        String prefix = claims.jti() + ":";
        if (value == null || !value.startsWith(prefix)) {
            throw unauthorized();
        }
        String role = value.substring(prefix.length());
        if (!"user".equals(role) && !"admin".equals(role)) {
            throw unauthorized();
        }
        return new Identity(claims.id(), role);
    }

    void revoke(String authorization, String role) {
        var claims = verified(authorization);
        accessRedis(() -> redis.execute(REVOKE, List.of(key(claims.id())), claims.jti() + ":" + role));
    }

    void checkLogin(String account) {
        String key = loginKey(account);
        String count = accessRedis(() -> redis.opsForValue().get(key));
        if (count != null && Long.parseLong(count) >= 5) {
            Long ttl = accessRedis(() -> redis.getExpire(key));
            if (ttl != null && ttl >= 0) {
                throw new LoginLocked(Math.max(1, ttl));
            }
        }
    }

    void loginFailed(String account) {
        accessRedis(() -> redis.execute(LOGIN_FAILURE, List.of(loginKey(account))));
    }

    void resetLoginFailures(String account) {
        accessRedis(() -> redis.delete(loginKey(account)));
    }

    private static String loginKey(String account) {
        return "oj:user:login-fail:" + account;
    }

    private Claims verified(String authorization) {
        if (authorization == null || authorization.length() > 4096 || !authorization.startsWith("Bearer ")) {
            throw unauthorized();
        }
        try {
            var token = SignedJWT.parse(authorization.substring(7));
            if (!JWSAlgorithm.RS256.equals(token.getHeader().getAlgorithm()) || !token.verify(verifier)) {
                throw unauthorized();
            }
            JWTClaimsSet claims = token.getJWTClaimsSet();
            if (!ISSUER.equals(claims.getIssuer()) || !claims.getAudience().contains(AUDIENCE)
                    || claims.getExpirationTime() == null
                    || !claims.getExpirationTime().toInstant().isAfter(Instant.now())
                    || claims.getJWTID() == null) {
                throw unauthorized();
            }
            return new Claims(Api.id(claims.getSubject()), claims.getJWTID());
        } catch (ParseException | JOSEException exception) {
            throw unauthorized();
        }
    }

    private static <T> T accessRedis(Supplier<T> operation) {
        try {
            return operation.get();
        } catch (DataAccessException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    private static String key(long id) {
        return "oj:user:token:" + id;
    }

    private static byte[] pem(String path, String type) throws IOException {
        String encoded = Files.readString(Path.of(path)).strip()
                .replace("-----BEGIN " + type + "-----", "").replace("-----END " + type + "-----", "");
        return Base64.getMimeDecoder().decode(encoded);
    }

    static ResponseStatusException unauthorized() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    public record Identity(long id, String role) {
    }

    private static final class LoginLocked extends ResponseStatusException {
        private static final long serialVersionUID = 1L;
        private final org.springframework.http.HttpHeaders headers = new org.springframework.http.HttpHeaders();

        private LoginLocked(long seconds) {
            super(HttpStatus.TOO_MANY_REQUESTS);
            headers.set("Retry-After", Long.toString(seconds));
        }

        @Override
        public org.springframework.http.HttpHeaders getHeaders() {
            return headers;
        }
    }

    private record Claims(long id, String jti) {
    }
}
