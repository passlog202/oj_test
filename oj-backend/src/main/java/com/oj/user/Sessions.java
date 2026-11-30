package com.oj.user;

import jakarta.servlet.http.HttpServletRequest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import com.oj.common.Api;
import com.oj.common.GatewayHeaders;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class Sessions {
    private static final Duration LIFETIME = Duration.ofMinutes(30);
    private static final Pattern BEARER_PATTERN = Pattern.compile("Bearer [A-Za-z0-9_-]{43}");
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private final Map<Long, String> tokenByUser = new ConcurrentHashMap<>();
    private final ObjectProvider<UserRepository> users;
    private final ObjectProvider<RedisSessions> distributedSessions;
    private final HttpServletRequest request;
    private final boolean distributed;

    public Sessions(ObjectProvider<UserRepository> users, ObjectProvider<RedisSessions> distributedSessions,
                    HttpServletRequest request, Environment env) {
        this.users = users;
        this.distributedSessions = distributedSessions;
        this.request = request;
        distributed = env.matchesProfiles("distributed");
    }

    String issue(UserRepository.User user) {
        return distributed ? distributedSessions.getObject().issue(user.id(), user.userRole())
                : issueLocal(user.id());
    }

    void checkLogin(String account) {
        distributedSessions.ifAvailable(store -> store.checkLogin(account));
    }

    void loginFailed(String account) {
        distributedSessions.ifAvailable(store -> store.loginFailed(account));
    }

    void resetLoginFailures(String account) {
        distributedSessions.ifAvailable(store -> store.resetLoginFailures(account));
    }

    private String issueLocal(long id) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Instant expires = Instant.now().plus(LIFETIME);
        tokenByUser.compute(id, (userId, previous) -> {
            sessions.put(token, new Session(userId, expires));
            if (previous != null && !previous.equals(token)) {
                sessions.remove(previous);
            }
            return token;
        });
        return token;
    }

    public RedisSessions.Identity require(String authorization) {
        if (distributed) {
            String id = request.getHeader(GatewayHeaders.USER);
            String role = request.getHeader(GatewayHeaders.ROLE);
            if (id == null || (!"user".equals(role) && !"admin".equals(role))) {
                throw unauthorized();
            }
            return new RedisSessions.Identity(Api.id(id), role);
        }
        Session session = sessions.get(token(authorization));
        if (session == null || !session.expires().isAfter(Instant.now())) {
            throw unauthorized();
        }
        var user = users.getObject().find(session.id()).orElseThrow(Sessions::unauthorized);
        return new RedisSessions.Identity(user.id(), user.userRole());
    }

    public RedisSessions.Identity requireAdmin(String authorization) {
        var user = require(authorization);
        if (!"admin".equals(user.role())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return user;
    }

    void revoke(String authorization) {
        if (distributed) {
            distributedSessions.getObject().revoke(authorization, require(authorization).role());
        } else {
            revokeLocal(authorization);
        }
    }

    private void revokeLocal(String authorization) {
        String token = token(authorization);
        Session session = sessions.get(token);
        if (session == null) {
            return;
        }
        tokenByUser.computeIfPresent(session.id(), (userId, current) -> {
            sessions.remove(token);
            return token.equals(current) ? null : current;
        });
        sessions.remove(token);
    }

    @Scheduled(fixedDelay = 60000)
    void purge() {
        Instant now = Instant.now();
        sessions.forEach((token, session) -> {
            if (!session.expires().isAfter(now) && sessions.remove(token, session)) {
                tokenByUser.remove(session.id(), token);
            }
        });
    }

    private static String token(String authorization) {
        if (authorization == null || !BEARER_PATTERN.matcher(authorization).matches()) {
            throw unauthorized();
        }
        return authorization.substring(7);
    }

    private static ResponseStatusException unauthorized() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    private record Session(long id, Instant expires) {
    }
}
