package com.oj.user;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class UserPasswordValidationTest {
    private final UserRepository users = mock(UserRepository.class);
    private final Sessions sessions = mock(Sessions.class);
    private final UserController controller = new UserController(users, sessions, new UserRegistrationService(users));

    @ParameterizedTest
    @ValueSource(ints = {4, 7})
    void rejectsTooFewUnicodeCodePointsBeforeAuthenticationOrRegistration(int length) {
        String password = "😀".repeat(length);
        var login = new UserController.LoginRequest("qa-user", password);
        var register = new UserController.RegisterRequest("qa-user", password, null);

        assertEquals(HttpStatus.BAD_REQUEST,
                assertThrows(ResponseStatusException.class, () -> controller.login(login)).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST,
                assertThrows(ResponseStatusException.class, () -> controller.register(register)).getStatusCode());
        verifyNoInteractions(users, sessions);
    }

    @ParameterizedTest
    @ValueSource(ints = {8, 18})
    void acceptsUnicodeFormatUpToSeventyTwoBytes(int length) {
        var login = new UserController.LoginRequest("qa-user", "😀".repeat(length));

        assertEquals(HttpStatus.UNAUTHORIZED,
                assertThrows(ResponseStatusException.class, () -> controller.login(login)).getStatusCode());
    }

    @Test
    void rejectsSeventyThreeBytesBeforeAuthentication() {
        var login = new UserController.LoginRequest("qa-user", "😀".repeat(18) + "a");

        assertEquals(HttpStatus.BAD_REQUEST,
                assertThrows(ResponseStatusException.class, () -> controller.login(login)).getStatusCode());
        verifyNoInteractions(users, sessions);
    }
}
