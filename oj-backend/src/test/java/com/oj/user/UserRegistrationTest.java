package com.oj.user;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

class UserRegistrationTest {
    private final UserRepository users = mock(UserRepository.class);
    private final Sessions sessions = mock(Sessions.class);
    private final UserController controller = new UserController(users, sessions, new UserRegistrationService(users));
    private final UserController.RegisterRequest request =
            new UserController.RegisterRequest("Qa.New-Admin", "test-password", null);

    @ParameterizedTest
    @EnumSource(value = HttpStatus.class, names = {"UNAUTHORIZED", "FORBIDDEN"})
    void refusesToCreateAdminWithoutAnAdministratorSession(HttpStatus status) {
        when(sessions.requireAdmin("session")).thenThrow(new ResponseStatusException(status));

        var failure = assertThrows(ResponseStatusException.class, () -> controller.registerAdmin("session", request));

        assertEquals(status, failure.getStatusCode());
        verifyNoInteractions(users);
    }

    @Test
    void storesNormalizedAccountAndHashedPasswordWithAdminRole() {
        when(users.insert(eq("qa.new-admin"), anyString(), eq("qa.new-admin"), eq("admin"))).thenReturn(42L);

        var response = controller.registerAdmin("session", request);

        verify(sessions).requireAdmin("session");
        var hash = ArgumentCaptor.forClass(String.class);
        verify(users).insert(eq("qa.new-admin"), hash.capture(), eq("qa.new-admin"), eq("admin"));
        assertTrue(new BCryptPasswordEncoder().matches(request.userPassword(), hash.getValue()));
        assertEquals(HttpStatus.CREATED, response.getStatusCode());
        assertEquals("/api/user/42", response.getHeaders().getLocation().toString());
        assertEquals("admin", response.getBody().data().userRole());
    }

    @Test
    void publicRegistrationKeepsTheUserRoleAndIssuesSessionToken() {
        when(users.insert(eq("qa.new-admin"), anyString(), eq("qa.new-admin"), eq("user"))).thenReturn(17L);
        when(sessions.issue(any(UserRepository.User.class))).thenReturn("reg-session-token");

        var response = controller.register(request);

        verify(users).insert(eq("qa.new-admin"), anyString(), eq("qa.new-admin"), eq("user"));
        assertEquals("reg-session-token", response.data().token());
        assertEquals("17", response.data().user().get("id"));
        assertEquals("user", response.data().user().get("userRole"));
    }

    @Test
    void reportsAccountConflictForAdminRegistration() {
        when(users.insert(anyString(), anyString(), anyString(), eq("admin")))
                .thenThrow(new DuplicateKeyException("duplicate"));

        var failure = assertThrows(ResponseStatusException.class, () -> controller.registerAdmin("session", request));

        assertEquals(HttpStatus.CONFLICT, failure.getStatusCode());
        assertEquals("ACCOUNT_EXISTS", failure.getReason());
    }
}
