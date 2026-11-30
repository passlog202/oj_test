package com.oj.user;

import java.util.Locale;

import com.oj.common.Api;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

@Service
@Profile("!distributed | user")
public class UserRegistrationService {
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder(10);
    private final UserRepository users;

    public UserRegistrationService(UserRepository users) {
        this.users = users;
    }

    CreatedAccount register(String account, String password, String name, Role role) {
        String userRole = role.name().toLowerCase(Locale.ROOT);
        try {
            long id = users.insert(account, passwords.encode(password), name, userRole);
            return new CreatedAccount(Long.toString(id), account, name, userRole);
        } catch (DuplicateKeyException exception) {
            throw Api.conflict("ACCOUNT_EXISTS");
        }
    }

    enum Role {
        USER, ADMIN
    }

    public record CreatedAccount(String id, String userAccount, String userName, String userRole) {
    }
}
