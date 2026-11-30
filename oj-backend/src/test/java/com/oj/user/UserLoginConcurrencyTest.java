package com.oj.user;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

class UserLoginConcurrencyTest {
    @Test
    void authenticatesWithSingleCredentialQueryAndReplacesPreviousLocalSession() {
        UserRepository users = mock(UserRepository.class);
        UserRepository.User user = new UserRepository.User(7L, "alice", "Alice", null, null, "user");
        String hash = new BCryptPasswordEncoder(10).encode("ValidPass123");
        when(users.credentials("alice")).thenReturn(Optional.of(new UserRepository.Credentials(user, hash)));
        when(users.find(7L)).thenReturn(Optional.of(user));

        @SuppressWarnings("unchecked")
        ObjectProvider<UserRepository> userProvider = mock(ObjectProvider.class);
        when(userProvider.getObject()).thenReturn(users);
        @SuppressWarnings("unchecked")
        ObjectProvider<RedisSessions> redisProvider = mock(ObjectProvider.class);
        Environment env = mock(Environment.class);
        Sessions sessions = new Sessions(userProvider, redisProvider, mock(HttpServletRequest.class), env);
        UserController controller = new UserController(users, sessions, new UserRegistrationService(users), 2);

        String firstToken = extractToken(controller.login(new UserController.LoginRequest("alice", "ValidPass123")));
        verify(users, never()).find(7L);
        assertEquals(7L, sessions.require("Bearer " + firstToken).id());

        String secondToken = extractToken(controller.login(new UserController.LoginRequest("alice", "ValidPass123")));
        assertEquals(HttpStatus.UNAUTHORIZED, assertThrows(ResponseStatusException.class,
                () -> sessions.require("Bearer " + firstToken)).getStatusCode());
        assertEquals(7L, sessions.require("Bearer " + secondToken).id());

        sessions.revoke("Bearer " + secondToken);
        assertEquals(HttpStatus.UNAUTHORIZED, assertThrows(ResponseStatusException.class,
                () -> sessions.require("Bearer " + secondToken)).getStatusCode());
    }

    @SuppressWarnings("unchecked")
    private static String extractToken(com.oj.common.Api.Result<?> result) {
        return ((java.util.Map<String, Object>) result.data()).get("token").toString();
    }
}
