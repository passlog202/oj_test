package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import com.oj.common.ServiceDirectory;
import com.oj.question.QuestionClient;
import com.oj.question.QuestionPort;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.ObjectMapper;

class StatisticsReconciliationTest {
    private static final long APPLIED_SUBMIT_ID = 9007199254740993L;
    private static final long MISSING_SUBMIT_ID = 9007199254740994L;
    private final JudgeRepository repository = mock(JudgeRepository.class);
    private final ObjectMapper json = new ObjectMapper();
    private final AtomicReference<String> request = new AtomicReference<>();
    private HttpServer server;

    @BeforeEach
    void startQuestionService() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.start();
    }

    @AfterEach
    void stopQuestionService() {
        server.stop(0);
    }

    @Test
    void confirmsAppliedEventAndOnlyRepublishesMissingEvent() {
        var transport = transport(200, """
                {"code":0,"message":"ok","data":{"appliedSubmitIds":["9007199254740993"]}}
                """);
        givenPendingEvents();

        transport.reconcile();

        assertEquals(json.readTree("""
                {"submitIds":["9007199254740993","9007199254740994"]}
                """), json.readTree(request.get()));
        verify(repository).statisticsToReconcile();
        verify(repository).brokerStatisticsApplied(11L);
        verify(repository).republishStatistics(12L);
        verifyNoMoreInteractions(repository);
    }

    @Test
    void republishesBothEventsAfterVerifiedEmptyResponse() {
        var transport = transport(200, """
                {"code":0,"message":"ok","data":{"appliedSubmitIds":[]}}
                """);
        givenPendingEvents();

        transport.reconcile();

        verify(repository).statisticsToReconcile();
        verify(repository).republishStatistics(11L);
        verify(repository).republishStatistics(12L);
        verifyNoMoreInteractions(repository);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"appliedSubmitIds\":null}", "{\"appliedSubmitIds\":{}}",
        "{\"appliedSubmitIds\":[9007199254740993]}", "{\"appliedSubmitIds\":[\"27\"]}",
        "{\"appliedSubmitIds\":[\"9007199254740993\",\"9007199254740993\"]}"})
    void defersEntireBatchAfterInvalidConfirmation(String data) {
        var transport = transport(200, "{\"code\":0,\"message\":\"ok\",\"data\":" + data + "}");
        givenPendingEvents();

        transport.reconcile();

        verify(repository).statisticsToReconcile();
        verifyNoMoreInteractions(repository);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{", "{\"code\":\"0\",\"message\":\"ok\",\"data\":{\"appliedSubmitIds\":[]}}"})
    void defersEntireBatchAfterInvalidEnvelope(String response) {
        assertDeferred(200, response);
    }

    @Test
    void defersEntireBatchAfterQuestionServiceUnavailable() {
        assertDeferred(503, "");
    }

    @Test
    void skipsLookupWhenNoEventsAreDue() {
        var questions = mock(QuestionPort.class);
        var transport = new RabbitJudgeTransport(null, repository, null, questions, json);
        when(repository.statisticsToReconcile()).thenReturn(List.of());

        transport.reconcile();

        verify(repository).statisticsToReconcile();
        verifyNoMoreInteractions(repository, questions);
    }

    private void assertDeferred(int status, String response) {
        var transport = transport(status, response);
        givenPendingEvents();

        transport.reconcile();

        verify(repository).statisticsToReconcile();
        verifyNoMoreInteractions(repository);
    }

    private void givenPendingEvents() {
        when(repository.statisticsToReconcile()).thenReturn(List.of(
                new JudgeRepository.StatisticsEvent(11L, APPLIED_SUBMIT_ID, 1L, Verdict.ACCEPTED.value()),
                new JudgeRepository.StatisticsEvent(12L, MISSING_SUBMIT_ID, 1L, Verdict.WRONG_ANSWER.value())));
    }

    private RabbitJudgeTransport transport(int status, String response) {
        server.createContext("/inner/question/stat-applied/lookup", exchange -> {
            try (exchange) {
                request.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(status, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        var routes = mock(ServiceDirectory.class);
        when(routes.get("question")).thenReturn("http://127.0.0.1:" + server.getAddress().getPort());
        return new RabbitJudgeTransport(null, repository, null, new QuestionClient(json, routes, "test-token"), json);
    }
}
