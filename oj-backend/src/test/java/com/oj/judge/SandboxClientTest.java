package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import com.oj.question.QuestionService;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class SandboxClientTest {
    @Test
    void verifiedCapacityResponseDoesNotBecomeExecutionFailure() throws IOException {
        var result = requestAgainst(429, "4", """
                {"code":42900,"message":"busy","data":{"reasonCode":"SANDBOX_CAPACITY"}}
                """);
        assertEquals(4, assertInstanceOf(SandboxClient.Capacity.class, result).delaySeconds());
    }

    @Test
    void rejectsCapacityWithoutValidRetryAfter() throws IOException {
        var result = requestAgainst(429, null, """
                {"code":42900,"message":"busy","data":{"reasonCode":"SANDBOX_CAPACITY"}}
                """);
        assertInstanceOf(SandboxClient.Retry.class, result);
    }

    @Test
    void rejectsMismatchedSandboxResultIdentity() throws IOException {
        var result = requestAgainst(200, null, """
                {"code":0,"data":{"outcome":"COMPILE_REJECTED","reason":"SOURCE_ERROR",
                    "submitId":"2","generation":1}}
                """);
        assertInstanceOf(SandboxClient.Retry.class, result);
    }

    @Test
    void acceptsVerifiedCompletion() throws IOException {
        assertEquals(Verdict.ACCEPTED, assertInstanceOf(SandboxClient.Result.class,
                requestAgainst(200, null, completion(",\"memoryKiB\":null"))).judgement().status());
    }

    @Test
    void retriesMissingOrNonIntegerMemoryInsteadOfPersistingIt() throws IOException {
        for (String memory : List.of("", ",\"memoryKiB\":0.5", ",\"memoryKiB\":\"1024\"",
                ",\"memoryKiB\":9223372036854775808")) {
            assertInstanceOf(SandboxClient.Retry.class, requestAgainst(200, null, completion(memory)));
        }
    }

    @Test
    void failsOverToHealthyNodeOnCapacityResponse() throws IOException {
        var hits1 = new AtomicInteger();
        var hits2 = new AtomicInteger();
        var busy = startStub(429, "5",
                "{\"code\":42900,\"message\":\"busy\",\"data\":{\"reasonCode\":\"SANDBOX_CAPACITY\"}}", hits1);
        var healthy = startStub(200, null, completion(",\"memoryKiB\":1024"), hits2);
        try {
            String urls = "http://127.0.0.1:" + busy.getAddress().getPort()
                    + ", http://127.0.0.1:" + healthy.getAddress().getPort();
            var outcome = executeAgainst(urls);
            assertEquals(Verdict.ACCEPTED, assertInstanceOf(SandboxClient.Result.class, outcome).judgement().status());
            assertEquals(1, hits1.get());
            assertEquals(1, hits2.get());
        } finally {
            busy.stop(0);
            healthy.stop(0);
        }
    }

    @Test
    void returnsShortestCapacityDelayWhenAllNodesAreBusy() throws IOException {
        var hits1 = new AtomicInteger();
        var hits2 = new AtomicInteger();
        String capacityBody = "{\"code\":42900,\"message\":\"busy\",\"data\":{\"reasonCode\":\"SANDBOX_CAPACITY\"}}";
        var node1 = startStub(429, "5", capacityBody, hits1);
        var node2 = startStub(429, "2", capacityBody, hits2);
        try {
            String urls = "http://127.0.0.1:" + node1.getAddress().getPort()
                    + ",http://127.0.0.1:" + node2.getAddress().getPort();
            var outcome = executeAgainst(urls);
            assertEquals(2, assertInstanceOf(SandboxClient.Capacity.class, outcome).delaySeconds());
            assertEquals(1, hits1.get());
            assertEquals(1, hits2.get());
        } finally {
            node1.stop(0);
            node2.stop(0);
        }
    }

    private static HttpServer startStub(int status, String retryAfter, String body, AtomicInteger hits)
            throws IOException {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/inner/sandbox/execute", exchange -> {
            hits.incrementAndGet();
            try (exchange) {
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                if (retryAfter != null) {
                    exchange.getResponseHeaders().set("Retry-After", retryAfter);
                }
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(status, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        server.start();
        return server;
    }

    private static SandboxClient.Outcome executeAgainst(String urls) {
        String digest = "sha256:" + "a".repeat(64);
        var client = new SandboxClient(urls, "test-token-".repeat(4), false, new ObjectMapper());
        var job = new JudgeRepository.Job(1, 1, 1, 1, "trusted fixture", "python", digest, new byte[16]);
        var cases = new QuestionService.ExecutionSpec(1000, 65536,
                List.of(new QuestionService.CaseText("", "answer")));
        return client.run(job, cases, () -> { });
    }

    private static String completion(String memory) {
        return """
                {"code":0,"data":{"outcome":"COMPLETED","submitId":"1","generation":1,"cases":[
                    {"index":0,"terminationReason":"EXITED","exitCode":0,"output":"answer","timeMs":10%s}
                ]}}
                """.formatted(memory);
    }

    private SandboxClient.Outcome requestAgainst(int status, String retryAfter, String body) throws IOException {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/inner/sandbox/execute", exchange -> {
            try (exchange) {
                var request = new ObjectMapper().readTree(exchange.getRequestBody());
                assertEquals("python", request.path("language").asText());
                assertEquals("sha256:" + "a".repeat(64), request.path("imageDigest").asText());
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                if (retryAfter != null) {
                    exchange.getResponseHeaders().set("Retry-After", retryAfter);
                }
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(status, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        server.start();
        try {
            String digest = "sha256:" + "a".repeat(64);
            String url = "http://127.0.0.1:" + server.getAddress().getPort();
            var client = new SandboxClient(url, "test-token-".repeat(4), false, new ObjectMapper());
            var job = new JudgeRepository.Job(1, 1, 1, 1, "trusted fixture", "python", digest, new byte[16]);
            var cases = new QuestionService.ExecutionSpec(1000, 65536,
                    List.of(new QuestionService.CaseText("", "answer")));
            return client.run(job, cases, () -> { });
        } finally {
            server.stop(0);
        }
    }
}
