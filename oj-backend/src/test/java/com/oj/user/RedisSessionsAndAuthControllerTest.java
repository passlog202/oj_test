package com.oj.user;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.oj.common.GatewayHeaders;
import com.oj.common.HttpErrors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

class RedisSessionsAndAuthControllerTest {
    @TempDir
    Path tempDir;

    @Test
    @SuppressWarnings("unchecked")
    void redisSessionsIssuesVerifiesRevokesLocksAndHandlesTamperedTokens() throws Exception {
        var generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        var pair = generator.generateKeyPair();
        var attackerPair = generator.generateKeyPair();

        Path pubFile = tempDir.resolve("jwt.pub");
        Path privFile = tempDir.resolve("jwt.key");
        Files.writeString(pubFile, "-----BEGIN PUBLIC KEY-----\n"
                + Base64.getMimeEncoder().encodeToString(pair.getPublic().getEncoded())
                + "\n-----END PUBLIC KEY-----\n");
        Files.writeString(privFile, "-----BEGIN PRIVATE KEY-----\n"
                + Base64.getMimeEncoder().encodeToString(pair.getPrivate().getEncoded())
                + "\n-----END PRIVATE KEY-----\n");

        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> values = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(values);
        Map<String, String> store = new HashMap<>();
        when(values.get(any())).thenAnswer(inv -> store.get(inv.getArgument(0)));
        org.mockito.Mockito.doAnswer(inv -> {
            store.put(inv.getArgument(0), inv.getArgument(1));
            return null;
        }).when(values).set(any(), any(), any(Duration.class));

        var env = new MockEnvironment()
                .withProperty("OJ_JWT_PUBLIC_KEY_FILE", pubFile.toString())
                .withProperty("OJ_JWT_PRIVATE_KEY_FILE", privFile.toString());
        env.setActiveProfiles("distributed", "user");

        var sessions = new RedisSessions(redis, env);
        String token = sessions.issue(77L, "admin");
        var identity = sessions.authenticate("Bearer " + token);
        assertEquals(77L, identity.id());
        assertEquals("admin", identity.role());

        assertUnauthorized(() -> sessions.authenticate(null));
        assertUnauthorized(() -> sessions.authenticate("Basic abc"));
        assertUnauthorized(() -> sessions.authenticate("Bearer not-a-jwt"));

        var wrongSig = new SignedJWT(new JWSHeader(JWSAlgorithm.RS256),
                new JWTClaimsSet.Builder().issuer("oj-user").audience("oj-api").subject("77")
                        .jwtID("jti-1").expirationTime(Date.from(Instant.now().plusSeconds(600))).build());
        wrongSig.sign(new RSASSASigner(attackerPair.getPrivate()));
        assertUnauthorized(() -> sessions.authenticate("Bearer " + wrongSig.serialize()));

        var expired = new SignedJWT(new JWSHeader(JWSAlgorithm.RS256),
                new JWTClaimsSet.Builder().issuer("oj-user").audience("oj-api").subject("77")
                        .jwtID("jti-2").expirationTime(Date.from(Instant.now().minusSeconds(10))).build());
        expired.sign(new RSASSASigner(pair.getPrivate()));
        assertUnauthorized(() -> sessions.authenticate("Bearer " + expired.serialize()));

        sessions.revoke("Bearer " + token, "admin");
        verify(redis).execute(any(RedisScript.class), eq(List.of("oj:user:token:77")), any());

        store.remove("oj:user:token:77");
        assertUnauthorized(() -> sessions.authenticate("Bearer " + token));

        store.put("oj:user:login-fail:alice", "5");
        when(redis.getExpire("oj:user:login-fail:alice")).thenReturn(120L);
        var locked = assertThrows(ResponseStatusException.class, () -> sessions.checkLogin("alice"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, locked.getStatusCode());
        assertEquals("120", locked.getHeaders().getFirst("Retry-After"));

        sessions.loginFailed("alice");
        verify(redis).execute(any(RedisScript.class), eq(List.of("oj:user:login-fail:alice")));
        sessions.resetLoginFailures("alice");
        verify(redis).delete("oj:user:login-fail:alice");

        doThrow(new QueryTimeoutException("redis timeout")).when(values).get(any());
        var unavailable = assertThrows(ResponseStatusException.class, () -> sessions.checkLogin("bob"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, unavailable.getStatusCode());
    }

    @Test
    @SuppressWarnings("unchecked")
    void sessionsAndUserControllerCoverDistributedAndProfileAdminEndpoints() throws Exception {
        UserRepository users = mock(UserRepository.class);
        RedisSessions redisSessions = mock(RedisSessions.class);
        ObjectProvider<UserRepository> userProvider = mock(ObjectProvider.class);
        ObjectProvider<RedisSessions> redisProvider = mock(ObjectProvider.class);
        when(userProvider.getObject()).thenReturn(users);
        when(redisProvider.getObject()).thenReturn(redisSessions);

        var httpRequest = new MockHttpServletRequest();
        var distEnv = new MockEnvironment();
        distEnv.setActiveProfiles("distributed", "user");
        var distSessions = new Sessions(userProvider, redisProvider, httpRequest, distEnv);

        assertUnauthorized(() -> distSessions.require(null));
        httpRequest.addHeader(GatewayHeaders.USER, "15");
        httpRequest.addHeader(GatewayHeaders.ROLE, "user");
        assertEquals(15L, distSessions.require(null).id());
        assertEquals(HttpStatus.FORBIDDEN,
                assertThrows(ResponseStatusException.class, () -> distSessions.requireAdmin(null)).getStatusCode());
        distSessions.revoke("Bearer jwt");
        verify(redisSessions).revoke("Bearer jwt", "user");

        var localEnv = new MockEnvironment();
        var localSessions = new Sessions(userProvider, redisProvider, new MockHttpServletRequest(), localEnv);
        var adminUser = new UserRepository.User(1L, "admin_acc", "Admin", "https://a", "bio", "admin");
        var normalUser = new UserRepository.User(2L, "alice", "Alice", null, null, "user");
        when(users.find(1L)).thenReturn(Optional.of(adminUser));
        when(users.find(2L)).thenReturn(Optional.of(normalUser));

        String adminToken = "Bearer " + localSessions.issue(adminUser);
        String secondAdminToken = "Bearer " + localSessions.issue(adminUser);
        assertUnauthorized(() -> localSessions.require(adminToken));
        assertEquals(1L, localSessions.requireAdmin(secondAdminToken).id());
        localSessions.purge();

        String userToken = "Bearer " + localSessions.issue(normalUser);
        UserRegistrationService reg = mock(UserRegistrationService.class);
        when(reg.register("new_admin", "StrongPass123", "NewAdmin", UserRegistrationService.Role.ADMIN))
                .thenReturn(new UserRegistrationService.CreatedAccount("9", "new_admin", "NewAdmin", "admin"));

        MockMvc mvc = MockMvcBuilders.standaloneSetup(new UserController(users, localSessions, reg))
                .setControllerAdvice(new HttpErrors())
                .build();

        mvc.perform(post("/api/user/admin/register")
                        .header("Authorization", secondAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userAccount\":\"New_Admin\",\"userPassword\":\"StrongPass123\","
                                + "\"userName\":\"NewAdmin\"}"))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "/api/user/9"));

        mvc.perform(get("/api/user/current").header("Authorization", userToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.userAccount").value("alice"));

        mvc.perform(get("/api/user/1").header("Authorization", userToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.userName").value("Admin"));

        mvc.perform(put("/api/user/profile")
                        .header("Authorization", userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userName\":\"Alice Updated\",\"userAvatar\":\"https://img\","
                                + "\"userProfile\":\"Hello\"}"))
                .andExpect(status().isOk());
        verify(users).update(2L, "Alice Updated", "https://img", "Hello");

        when(users.list(20, 0L)).thenReturn(List.of(adminUser, normalUser));
        when(users.count()).thenReturn(2L);
        mvc.perform(get("/api/user/list").header("Authorization", secondAdminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(2));

        mvc.perform(get("/api/user/list")
                        .header("Authorization", secondAdminToken)
                        .param("pageSize", "101"))
                .andExpect(status().isBadRequest());

        mvc.perform(post("/api/user/logout").header("Authorization", userToken))
                .andExpect(status().isOk());
        assertUnauthorized(() -> localSessions.require(userToken));
    }

    private static void assertUnauthorized(Runnable action) {
        var error = assertThrows(ResponseStatusException.class, action::run);
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatusCode());
    }
}
