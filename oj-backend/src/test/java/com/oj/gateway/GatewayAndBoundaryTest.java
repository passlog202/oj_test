package com.oj.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;

import com.alibaba.nacos.api.exception.NacosException;
import com.oj.common.Api;
import com.oj.common.GatewayHeaders;
import com.oj.common.HttpErrors;
import com.oj.common.RequestBoundary;
import com.oj.common.ServiceDirectory;
import com.oj.user.RedisSessions;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

class GatewayAndBoundaryTest {
    private static final String GATEWAY_TOKEN = "g".repeat(32);
    private final ObjectMapper json = new ObjectMapper();
    private HttpServer upstream;

    @BeforeEach
    void startUpstream() throws IOException {
        upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        upstream.start();
    }

    @AfterEach
    void stopUpstream() {
        upstream.stop(0);
    }

    @Test
    void gatewayRoutesWhitelistedPathsStripsSpoofedHeadersAndHandlesErrors() throws Exception {
        RedisSessions sessions = mock(RedisSessions.class);
        ServiceDirectory routes = mock(ServiceDirectory.class);
        String origin = "http://127.0.0.1:" + upstream.getAddress().getPort();
        when(routes.get("user")).thenReturn(origin);
        when(routes.get("judge")).thenReturn(origin);
        when(sessions.authenticate("Bearer valid")).thenReturn(new RedisSessions.Identity(42L, "admin"));

        assertThrows(IllegalArgumentException.class, () -> new GatewayController(
                sessions, routes, new MockEnvironment().withProperty("OJ_GATEWAY_TOKEN", "short")));

        AtomicReference<Headers> capturedHeaders = new AtomicReference<>();
        AtomicReference<String> capturedQuery = new AtomicReference<>();
        upstream.createContext("/api/user/login", exchange -> {
            try (exchange) {
                capturedHeaders.set(exchange.getRequestHeaders());
                byte[] bytes = "{\"code\":0,\"message\":\"ok\",\"data\":{}}".getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        upstream.createContext("/api/contest/list", exchange -> {
            try (exchange) {
                capturedHeaders.set(exchange.getRequestHeaders());
                capturedQuery.set(exchange.getRequestURI().getRawQuery());
                byte[] bytes = "{\"code\":0,\"message\":\"ok\",\"data\":{}}".getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.getResponseHeaders().set("Cache-Control", "no-store");
                exchange.sendResponseHeaders(200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        upstream.createContext("/api/user/logout", exchange -> {
            try (exchange) {
                capturedHeaders.set(exchange.getRequestHeaders());
                byte[] bytes = "{\"code\":0,\"message\":\"ok\",\"data\":null}".getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });

        var env = new MockEnvironment().withProperty("OJ_GATEWAY_TOKEN", GATEWAY_TOKEN);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new GatewayController(sessions, routes, env))
                .setControllerAdvice(new HttpErrors())
                .build();

        mvc.perform(get("/api/unknown/path")).andExpect(status().isNotFound());
        mvc.perform(get("/inner/question/1/published-revision")).andExpect(status().isNotFound());

        mvc.perform(post("/api/user/login")
                        .header(GatewayHeaders.USER, "999")
                        .header(GatewayHeaders.ROLE, "admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userAccount\":\"alice\",\"userPassword\":\"Password123\"}"))
                .andExpect(status().isOk());
        assertEquals(GATEWAY_TOKEN, capturedHeaders.get().getFirst(GatewayHeaders.TOKEN));
        assertNull(capturedHeaders.get().getFirst(GatewayHeaders.USER));
        assertNull(capturedHeaders.get().getFirst(GatewayHeaders.ROLE));

        mvc.perform(get("/api/contest/list")
                        .queryParam("current", "2")
                        .header("Authorization", "Bearer valid")
                        .header("Idempotency-Key", "idem-xyz"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"));
        assertEquals("current=2", capturedQuery.get());
        assertEquals("42", capturedHeaders.get().getFirst(GatewayHeaders.USER));
        assertEquals("admin", capturedHeaders.get().getFirst(GatewayHeaders.ROLE));
        assertEquals("idem-xyz", capturedHeaders.get().getFirst("Idempotency-Key"));

        mvc.perform(post("/api/user/logout").header("Authorization", "Bearer valid"))
                .andExpect(status().isOk());
        assertEquals("Bearer valid", capturedHeaders.get().getFirst("Authorization"));

        when(routes.get("question")).thenReturn("http://127.0.0.1:1");
        mvc.perform(get("/api/question/list").header("Authorization", "Bearer valid"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "1"));
    }

    @Test
    void requestBoundaryAndHttpErrorsEnforceGatewayTokenPayloadCapsAndErrorCodes() throws Exception {
        var badEnv = new MockEnvironment().withProperty("OJ_GATEWAY_TOKEN", "short");
        badEnv.setActiveProfiles("distributed", "judge");
        assertThrows(IllegalArgumentException.class, () -> new RequestBoundary(json, badEnv));

        var distEnv = new MockEnvironment().withProperty("OJ_GATEWAY_TOKEN", GATEWAY_TOKEN);
        distEnv.setActiveProfiles("distributed", "question");
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new ProbeController())
                .setControllerAdvice(new HttpErrors())
                .addFilters(new RequestBoundary(json, distEnv))
                .build();

        mvc.perform(get("/api/question/list"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().exists("X-Trace-Id"));

        mvc.perform(get("/inner/question/101/published-revision"))
                .andExpect(status().isOk());

        byte[] overTwoMiB = new byte[2 * 1024 * 1024 + 16];
        mvc.perform(post("/api/question")
                        .header(GatewayHeaders.TOKEN, GATEWAY_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(overTwoMiB))
                .andExpect(status().isPayloadTooLarge());

        mvc.perform(post("/api/question/streaming")
                        .header(GatewayHeaders.TOKEN, GATEWAY_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .with(request -> {
                            request.addHeader("Transfer-Encoding", "chunked");
                            return request;
                        })
                        .content("{\"value\":\"ok\"}"))
                .andExpect(status().isOk());

        mvc.perform(put("/api/question/10/draft/cases")
                        .header(GatewayHeaders.TOKEN, GATEWAY_TOKEN)
                        .contentType(MediaType.APPLICATION_OCTET_STREAM)
                        .content(new byte[3 * 1024 * 1024]))
                .andExpect(status().isOk());

        mvc.perform(get("/api/probe/header").header(GatewayHeaders.TOKEN, GATEWAY_TOKEN))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/probe/type").param("n", "abc").header(GatewayHeaders.TOKEN, GATEWAY_TOKEN))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/question/streaming")
                        .header(GatewayHeaders.TOKEN, GATEWAY_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{broken"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/probe/db-down").header(GatewayHeaders.TOKEN, GATEWAY_TOKEN))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "1"));
        mvc.perform(get("/api/probe/boom").header(GatewayHeaders.TOKEN, GATEWAY_TOKEN))
                .andExpect(status().isInternalServerError());
        mvc.perform(get("/api/probe/429").header(GatewayHeaders.TOKEN, GATEWAY_TOKEN))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "1"));
    }

    @Test
    void serviceDirectoryValidatesRolesAndStaticOrigins() throws NacosException {
        var noRole = new MockEnvironment().withProperty("server.port", "8100");
        noRole.setActiveProfiles("distributed");
        assertThrows(IllegalArgumentException.class, () -> new ServiceDirectory(noRole));

        var twoRoles = new MockEnvironment().withProperty("server.port", "8100");
        twoRoles.setActiveProfiles("distributed", "user", "judge");
        assertThrows(IllegalArgumentException.class, () -> new ServiceDirectory(twoRoles));

        var invalidOrigin = new MockEnvironment()
                .withProperty("server.port", "8100")
                .withProperty("OJ_QUESTION_URL", "http://127.0.0.1:8102/extra");
        invalidOrigin.setActiveProfiles("distributed", "judge");
        assertThrows(IllegalArgumentException.class, () -> new ServiceDirectory(invalidOrigin));

        var gatewayEnv = new MockEnvironment()
                .withProperty("server.port", "8100")
                .withProperty("OJ_USER_URL", "http://127.0.0.1:8101")
                .withProperty("OJ_QUESTION_URL", "http://127.0.0.1:8102")
                .withProperty("OJ_JUDGE_URL", "https://judge.example.internal:8443");
        gatewayEnv.setActiveProfiles("distributed", "gateway");
        var directory = new ServiceDirectory(gatewayEnv);
        assertEquals("http://127.0.0.1:8101", directory.get("user"));
        assertEquals("http://127.0.0.1:8102", directory.get("question"));
        assertEquals("https://judge.example.internal:8443", directory.get("judge"));
        var missing = assertThrows(ResponseStatusException.class, () -> directory.get("unknown"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, missing.getStatusCode());

        var userEnv = new MockEnvironment().withProperty("server.port", "8101");
        userEnv.setActiveProfiles("distributed", "user");
        assertNotNull(new ServiceDirectory(userEnv));
    }

    @RestController
    static class ProbeController {
        @GetMapping("/api/question/list")
        Api.Result<String> list() {
            return Api.ok("ok");
        }

        @GetMapping("/inner/question/101/published-revision")
        Api.Result<String> inner() {
            return Api.ok("201");
        }

        @PostMapping("/api/question")
        Api.Result<String> create(@RequestBody byte[] body) {
            return Api.ok(Integer.toString(body.length));
        }

        @PostMapping("/api/question/streaming")
        Api.Result<String> streaming(@RequestBody Payload payload) {
            return Api.ok(payload.value());
        }

        @PutMapping("/api/question/10/draft/cases")
        Api.Result<String> cases(@RequestBody byte[] body) {
            return Api.ok(Integer.toString(body.length));
        }

        @GetMapping("/api/probe/header")
        Api.Result<String> header(@RequestHeader("X-Required") String value) {
            return Api.ok(value);
        }

        @GetMapping("/api/probe/type")
        Api.Result<Integer> type(@RequestParam int n) {
            return Api.ok(n);
        }

        @GetMapping("/api/probe/db-down")
        Api.Result<String> dbDown() {
            throw new DataAccessResourceFailureException("db down");
        }

        @GetMapping("/api/probe/boom")
        Api.Result<String> boom() {
            throw new IllegalStateException("unexpected");
        }

        @GetMapping("/api/probe/429")
        Api.Result<String> rateLimited() {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }

        record Payload(String value) {
        }
    }
}
