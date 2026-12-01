package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import com.oj.common.HttpErrors;
import com.oj.question.QuestionPort;
import com.oj.user.RedisSessions;
import com.oj.user.Sessions;
import com.rabbitmq.client.Channel;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.AmqpConnectException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.ChannelCallback;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

class JudgeControllerAndTransportTest {
    private final JudgeRepository submissions = mock(JudgeRepository.class);
    private final Sessions sessions = mock(Sessions.class);
    private final QuestionPort questions = mock(QuestionPort.class);
    private final SandboxClient sandbox = mock(SandboxClient.class);
    private final ObjectMapper json = new ObjectMapper();
    private SubmitCodeService submitCode;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        submitCode = new SubmitCodeService(submissions, questions, sandbox);
        mvc = MockMvcBuilders.standaloneSetup(new JudgeController(submissions, sessions, submitCode, sandbox))
                .setControllerAdvice(new HttpErrors())
                .build();
        when(sessions.require("Bearer user")).thenReturn(new RedisSessions.Identity(10L, "user"));
        when(sessions.require("Bearer other")).thenReturn(new RedisSessions.Identity(20L, "user"));
        when(sessions.require("Bearer admin")).thenReturn(new RedisSessions.Identity(1L, "admin"));
        when(sessions.requireAdmin("Bearer admin")).thenReturn(new RedisSessions.Identity(1L, "admin"));
    }

    @Test
    void progressWaitsForCommittedResultAndKeepsPayloadLightweight() throws Exception {
        var controller = new SubmissionProgressController(submissions, sessions);
        var progressMvc = MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(new HttpErrors()).build();
        when(submissions.progress(List.of(301L))).thenReturn(List.of(
                new JudgeRepository.Progress(301L, 10L, JudgeRepository.ProgressCode.SANDBOX_ACCEPTED)));
        progressMvc.perform(get("/api/judge/progress/301").header("Authorization", "Bearer other"))
                .andExpect(status().isNotFound());
        progressMvc.perform(get("/api/judge/progress/301").header("Authorization", "Bearer user")
                        .param("waitMs", "3001")).andExpect(status().isBadRequest());

        var immediate = progressMvc.perform(get("/api/judge/progress/301").header("Authorization", "Bearer user"))
                .andExpect(request().asyncStarted()).andReturn();
        progressMvc.perform(asyncDispatch(immediate)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.progressCode").value("SANDBOX_ACCEPTED"));

        var waiting = progressMvc.perform(get("/api/judge/progress/301")
                        .header("Authorization", "Bearer user").param("waitMs", "3000"))
                .andExpect(request().asyncStarted()).andReturn();
        controller.notifyReady();
        when(submissions.progress(Set.of(301L))).thenReturn(List.of(
                new JudgeRepository.Progress(301L, 10L, JudgeRepository.ProgressCode.RESULT_READY)));
        controller.notifyReady();
        progressMvc.perform(asyncDispatch(waiting)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.submitId").value("301"))
                .andExpect(jsonPath("$.data.progressCode").value("RESULT_READY"))
                .andExpect(jsonPath("$.data.judgeInfo").doesNotExist());
    }

    @Test
    void judgeControllerCoversLanguagesStatusDetailBolaAndLists() throws Exception {
        when(sandbox.configured()).thenReturn(false);
        mvc.perform(get("/api/judge/languages").header("Authorization", "Bearer user"))
                .andExpect(status().isServiceUnavailable());

        when(sandbox.configured()).thenReturn(true);
        when(submissions.languages()).thenReturn(List.of(
                new JudgeRepository.Language("python", "Python 3", "3.12", "sha256:py"),
                new JudgeRepository.Language("rust", "Rust", "1.80", "sha256:rs")));
        when(sandbox.accepts("python", "sha256:py")).thenReturn(true);
        when(sandbox.accepts("rust", "sha256:rs")).thenReturn(false);

        mvc.perform(get("/api/judge/languages").header("Authorization", "Bearer user"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].code").value("python"));

        var view = new JudgeRepository.SubmissionView(
                "301", 10L, "101", Verdict.ACCEPTED, "python",
                Judgement.result(Verdict.ACCEPTED, 2, 2, 12L, 4096L).info(),
                "2026-11-29T00:00:00Z", null);
        when(submissions.view(301L)).thenReturn(Optional.of(view));

        mvc.perform(get("/api/judge/status/301").header("Authorization", "Bearer user"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("ACCEPTED"));

        mvc.perform(get("/api/judge/detail/301").header("Authorization", "Bearer other"))
                .andExpect(status().isNotFound());

        mvc.perform(get("/api/judge/detail/301").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.language").value("python"));

        when(submissions.list(10L, 101L, Verdict.ACCEPTED.value(), 20, 0L)).thenReturn(List.of(view));
        when(submissions.count(10L, 101L, Verdict.ACCEPTED.value())).thenReturn(1L);
        mvc.perform(get("/api/judge/list")
                        .header("Authorization", "Bearer user")
                        .param("questionId", "101")
                        .param("status", "ACCEPTED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));

        when(submissions.list(null, null, null, 20, 0L)).thenReturn(List.of(view));
        when(submissions.count(null, null, null)).thenReturn(1L);
        mvc.perform(get("/api/judge/list/all").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));

        mvc.perform(get("/api/judge/list")
                        .header("Authorization", "Bearer user")
                        .param("current", "0"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void submitCodeServiceValidatesInputsIdempotencyConflictAndUnavailableLanguage() throws Exception {
        when(sandbox.configured()).thenReturn(true);

        mvc.perform(post("/api/judge/submit")
                        .header("Authorization", "Bearer user")
                        .header("Idempotency-Key", "bad key!")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"questionId\":\"101\",\"language\":\"python\",\"code\":\"print(1)\"}"))
                .andExpect(status().isBadRequest());

        mvc.perform(post("/api/judge/submit")
                        .header("Authorization", "Bearer user")
                        .header("Idempotency-Key", "valid-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"questionId\":\"101\",\"language\":\"python\",\"code\":\"   \"}"))
                .andExpect(status().isBadRequest());

        when(submissions.existing(eq(10L), any())).thenReturn(
                Optional.of(new JudgeRepository.Idempotent(301L, new byte[32])));
        var conflict = assertThrows(ResponseStatusException.class, () -> submitCode.submit(
                10L, "reused-key", new SubmitCodeRequest("101", "python", "print(2)"), null));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatusCode());
        assertEquals("IDEMPOTENCY_KEY_REUSED", conflict.getReason());

        when(submissions.existing(eq(10L), any())).thenReturn(Optional.empty());
        when(questions.publishedRevision(101L)).thenReturn(201L);
        when(submissions.insert(any(), any())).thenThrow(new JudgeRepository.LanguageUnavailable());
        var badLang = assertThrows(ResponseStatusException.class, () -> submitCode.submit(
                10L, "fresh-key", new SubmitCodeRequest("101", "cobol", "DISPLAY 1"), null));
        assertEquals(HttpStatus.BAD_REQUEST, badLang.getStatusCode());
        assertEquals("LANGUAGE_UNAVAILABLE", badLang.getReason());
    }

    @Test
    @SuppressWarnings("unchecked")
    void rabbitJudgeTransportCoversTopologyRelayConsumptionAndRecovery() throws Exception {
        RabbitTemplate rabbit = mock(RabbitTemplate.class);
        JudgeWorker worker = mock(JudgeWorker.class);
        var transport = new RabbitJudgeTransport(rabbit, submissions, worker, questions, json);

        assertNotNull(transport.judgeTopology());

        when(rabbit.execute(any(ChannelCallback.class))).thenReturn(true);
        assertTrue(transport.brokerReachable());
        when(rabbit.execute(any(ChannelCallback.class)))
                .thenThrow(new AmqpConnectException(new RuntimeException("down")));
        assertFalse(transport.brokerReachable());

        var claim = new JudgeRepository.PublishClaim(
                new JudgeRepository.BrokerEvent(51L, 301L, 1, "JUDGE_FINISHED", 0, 101L, Verdict.ACCEPTED.value()),
                new byte[16]);
        when(submissions.claimForBroker()).thenReturn(Optional.of(claim), Optional.empty());
        doAnswer(inv -> {
            CorrelationData cd = inv.getArgument(3);
            cd.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(rabbit).send(any(), any(), any(Message.class), any(CorrelationData.class));

        transport.relay();
        verify(submissions).confirmBroker(claim, true);

        Channel channel = mock(Channel.class);
        Message malformed = MessageBuilder.withBody("{bad".getBytes(StandardCharsets.UTF_8))
                .setDeliveryTag(1L).build();
        transport.consumeSubmission(malformed, channel);
        verify(channel).basicReject(1L, false);

        Message submitMsg = MessageBuilder.withBody(
                        "{\"schemaVersion\":1,\"eventId\":\"52\",\"submitId\":\"301\",\"generation\":1}"
                                .getBytes(StandardCharsets.UTF_8))
                .setDeliveryTag(2L).build();
        var submitEvent = new JudgeRepository.BrokerEvent(52L, 301L, 1, "JUDGE_SUBMIT", 0, 101L, 0);
        var job = new JudgeRepository.Job(301L, 101L, 201L, 1, "print(1)", "python", "sha256:py", new byte[16]);
        when(submissions.brokerEvent(52L)).thenReturn(Optional.of(submitEvent));
        when(submissions.claimDelivered(301L, 1)).thenReturn(Optional.of(job));
        transport.consumeSubmission(submitMsg, channel);
        verify(worker).execute(job);
        verify(channel).basicAck(2L, false);

        Message statMsg = MessageBuilder.withBody(("{\"schemaVersion\":1,\"eventId\":\"51\",\"submitId\":\"301\","
                        + "\"generation\":1,\"questionId\":\"101\",\"accepted\":true}")
                        .getBytes(StandardCharsets.UTF_8))
                .setDeliveryTag(3L).build();
        when(submissions.brokerEvent(51L)).thenReturn(Optional.of(claim.event()));
        transport.consumeStatistics(statMsg, channel);
        verify(questions).applyStatistics(301L, 51L, 101L, true);
        verify(submissions).brokerStatisticsApplied(51L);
        verify(channel).basicAck(3L, false);

        doThrow(new IllegalStateException("transient")).when(questions).applyStatistics(301L, 51L, 101L, true);
        Message retryStatMsg = MessageBuilder.withBody(("{\"schemaVersion\":1,\"eventId\":\"51\","
                        + "\"submitId\":\"301\",\"generation\":1,\"questionId\":\"101\",\"accepted\":true}")
                        .getBytes(StandardCharsets.UTF_8))
                .setDeliveryTag(4L).build();
        transport.consumeStatistics(retryStatMsg, channel);
        verify(channel).basicNack(4L, false, true);

        org.mockito.Mockito.reset(rabbit);
        when(rabbit.execute(any(ChannelCallback.class))).thenReturn(0);
        transport.recoverUnclaimedDeliveries();
        verify(submissions).recoverBrokerDispatches();
    }
}
