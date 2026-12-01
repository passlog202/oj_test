package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.net.URI;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.oj.common.Api;
import com.oj.common.Db;
import com.oj.common.HttpErrors;
import com.oj.judge.ContestModels.CellState;
import com.oj.judge.ContestModels.CreateRequest;
import com.oj.judge.ContestModels.Problem;
import com.oj.judge.ContestModels.State;
import com.oj.question.QuestionPort;
import com.oj.question.QuestionService.ContestStatement;
import com.oj.user.RedisSessions;
import com.oj.user.Sessions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

class ContestServiceAndControllerTest {
    private static final Instant BASE = Instant.parse("2026-12-01T10:00:00Z");
    private final ContestRepository repo = mock(ContestRepository.class);
    private final QuestionPort questions = mock(QuestionPort.class);
    private final SubmitCodeService submitService = mock(SubmitCodeService.class);
    private final Sessions sessions = mock(Sessions.class);
    private ContestService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        Db db = mock(Db.class);
        PlatformTransactionManager tx = new PlatformTransactionManager() {
            @Override
            public TransactionStatus getTransaction(TransactionDefinition definition) {
                return new SimpleTransactionStatus();
            }

            @Override
            public void commit(TransactionStatus status) {
            }

            @Override
            public void rollback(TransactionStatus status) {
            }
        };
        when(db.transactions()).thenReturn(new TransactionTemplate(tx));
        service = new ContestService(repo, questions, db);
        mvc = MockMvcBuilders.standaloneSetup(new ContestController(service, submitService, sessions))
                .setControllerAdvice(new HttpErrors())
                .build();
        when(sessions.require("Bearer user")).thenReturn(new RedisSessions.Identity(10L, "user"));
        when(sessions.require("Bearer admin")).thenReturn(new RedisSessions.Identity(1L, "admin"));
        when(sessions.requireAdmin("Bearer admin")).thenReturn(new RedisSessions.Identity(1L, "admin"));
        when(sessions.requireAdmin("Bearer user")).thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN));
    }

    @Test
    void validatesScheduleAndCreationBoundaries() {
        Instant start = BASE.plusSeconds(3600);
        Instant freeze = BASE.plusSeconds(5400);
        Instant end = BASE.plusSeconds(7200);
        when(repo.now()).thenReturn(BASE);

        assertBadRequest(() -> service.create(1L,
                new CreateRequest("   ", "", start, freeze, end, null, List.of("101"))));
        assertBadRequest(() -> service.create(1L,
                new CreateRequest("Title", "", start, freeze, end, null, List.of())));
        assertBadRequest(() -> service.create(1L,
                new CreateRequest("Title", "", start, freeze, end, null, List.of("101", "101"))));
        assertBadRequest(() -> service.create(1L,
                new CreateRequest("Title", "", end, null, start, null, List.of("101"))));
        assertBadRequest(() -> service.create(1L,
                new CreateRequest("Title", "", start, start, end, null, List.of("101"))));
        assertBadRequest(() -> service.create(1L,
                new CreateRequest("Title", "", start, end.plusSeconds(60), end, null, List.of("101"))));
        assertBadRequest(() -> service.create(1L,
                new CreateRequest("Title", "", start, null, end, end.plusSeconds(60), List.of("101"))));
        assertBadRequest(() -> service.create(1L,
                new CreateRequest("Title", "", start, freeze, end, freeze, List.of("101"))));
        assertBadRequest(() -> service.create(1L,
                new CreateRequest("Title", "", start.plusNanos(500), null, end, null, List.of("101"))));

        when(repo.now()).thenReturn(start);
        var past = assertThrows(ResponseStatusException.class, () -> service.create(1L,
                new CreateRequest("Title", "Desc", start, freeze, end, null, List.of("101"))));
        assertEquals(HttpStatus.CONFLICT, past.getStatusCode());
        assertEquals("CONTEST_START_IN_PAST", past.getReason());

        when(repo.now()).thenReturn(BASE);
        var draft = new ContestRepository.Contest(50L, "Weekly", "Desc", start, freeze, end,
                end.plusSeconds(600), false, false, 1);
        when(repo.create(eq(1L), any(), eq(List.of(101L)))).thenReturn(50L);
        when(repo.get(50L)).thenReturn(draft);
        var summary = service.create(1L,
                new CreateRequest("Weekly", "Desc", start, freeze, end, end.plusSeconds(600), List.of("101")));
        assertEquals("50", summary.id());
        assertEquals(State.DRAFT, summary.state());
    }

    @Test
    void coversPublishVisibilityStatementAndFrozenVsAdminLeaderboard() {
        Instant start = BASE.plusSeconds(600);
        Instant freeze = BASE.plusSeconds(1200);
        Instant end = BASE.plusSeconds(1800);
        var draft = new ContestRepository.Contest(50L, "Weekly", "Desc", start, freeze, end, null, false, false, 1);
        var published = new ContestRepository.Contest(50L, "Weekly", "Desc", start, freeze, end, null, true, false, 2);
        var unfrozen = new ContestRepository.Contest(50L, "Weekly", "Desc", start, freeze, end, null, true, true, 3);

        assertBadRequest(() -> service.publish(50L, 0));

        when(repo.get(50L)).thenReturn(draft);
        when(repo.now()).thenReturn(start);
        assertEquals(HttpStatus.CONFLICT,
                assertThrows(ResponseStatusException.class, () -> service.publish(50L, 1)).getStatusCode());

        when(repo.now()).thenReturn(BASE);
        when(repo.questionIds(50L)).thenReturn(List.of(101L));
        var stmt = new ContestStatement("101", "201", "Two Sum", "Body", 1000, 65536);
        when(questions.contestStatement(101L)).thenReturn(stmt);
        when(repo.get(50L)).thenReturn(draft, published);
        var pubSummary = service.publish(50L, 1);
        assertEquals(State.UPCOMING, pubSummary.state());
        verify(repo).publish(50L, 1, List.of(stmt));

        when(repo.get(50L)).thenReturn(draft);
        assertEquals(HttpStatus.NOT_FOUND,
                assertThrows(ResponseStatusException.class, () -> service.detail(50L, 10L, false)).getStatusCode());
        when(repo.problems(50L)).thenReturn(List.of(new Problem("101", 1, "Two Sum")));
        assertEquals(1, service.detail(50L, 1L, true).problems().size());

        when(repo.get(50L)).thenReturn(published);
        when(repo.now()).thenReturn(BASE);
        assertEquals(List.of(), service.detail(50L, 10L, false).problems());
        assertEquals(HttpStatus.NOT_FOUND,
                assertThrows(ResponseStatusException.class, () -> service.statement(50L, 101L)).getStatusCode());

        when(repo.now()).thenReturn(start.plusSeconds(60));
        when(repo.statement(50L, 101L)).thenReturn(Optional.of(stmt));
        assertEquals("Two Sum", service.statement(50L, 101L).title());

        when(repo.participants(50L)).thenReturn(List.of(10L));
        when(repo.attempts(eq(published), any())).thenReturn(List.of(
                new ContestLeaderboard.Attempt(10L, 101L, freeze.plusSeconds(10), Verdict.ACCEPTED.value())));
        when(repo.now()).thenReturn(freeze.plusSeconds(30));

        var userBoard = service.leaderboard(50L, false, 1, 20);
        assertTrue(userBoard.masked());
        assertEquals(State.FROZEN, userBoard.state());
        assertEquals(0, userBoard.records().getFirst().solvedCount());
        assertEquals(CellState.PENDING_FROZEN, userBoard.records().getFirst().problems().getFirst().state());

        var adminBoard = service.leaderboard(50L, true, 1, 20);
        assertFalse(adminBoard.masked());
        assertEquals(1, adminBoard.records().getFirst().solvedCount());
        assertEquals(CellState.SOLVED, adminBoard.records().getFirst().problems().getFirst().state());

        when(repo.unfreeze(50L)).thenReturn(unfrozen);
        when(repo.now()).thenReturn(end.plusSeconds(10));
        assertEquals(State.UNFROZEN, service.unfreeze(50L).state());
        when(repo.get(50L)).thenReturn(unfrozen);
        assertFalse(service.leaderboard(50L, false, 1, 20).masked());

        assertBadRequest(() -> service.list(false, 0, 20));
        assertBadRequest(() -> service.leaderboard(50L, false, 1, 101));
    }

    @Test
    void coversContestControllerHttpRoutes() throws Exception {
        Instant start = BASE.plusSeconds(600);
        Instant freeze = BASE.plusSeconds(1200);
        Instant end = BASE.plusSeconds(1800);
        var contest = new ContestRepository.Contest(50L, "Weekly", "Desc", start, freeze, end, null, true, false, 2);
        when(repo.now()).thenReturn(start.plusSeconds(30));
        when(repo.get(50L)).thenReturn(contest);
        when(repo.list(false, 20, 0L)).thenReturn(List.of(contest));
        when(repo.count(false)).thenReturn(1L);
        when(repo.problems(50L)).thenReturn(List.of(new Problem("101", 1, "Two Sum")));
        when(repo.joined(50L, 10L)).thenReturn(true);
        when(repo.participants(50L)).thenReturn(List.of(10L));
        when(repo.attempts(eq(contest), any())).thenReturn(List.of());
        when(repo.statement(50L, 101L)).thenReturn(Optional.of(
                new ContestStatement("101", "201", "Two Sum", "Body", 1000, 65536)));

        when(repo.now()).thenReturn(BASE);
        when(repo.create(eq(1L), any(), eq(List.of(101L)))).thenReturn(50L);
        mvc.perform(post("/api/contest")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Weekly\",\"description\":\"Desc\",\"startTime\":\"" + start
                                + "\",\"freezeTime\":\"" + freeze + "\",\"endTime\":\"" + end
                                + "\",\"questionIds\":[\"101\"]}"))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "/api/contest/50"));

        mvc.perform(get("/api/contest/list").header("Authorization", "Bearer user"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));

        mvc.perform(get("/api/contest/list")
                        .header("Authorization", "Bearer user")
                        .param("includeDrafts", "true"))
                .andExpect(status().isForbidden());

        when(repo.now()).thenReturn(start.plusSeconds(30));
        mvc.perform(get("/api/contest/50").header("Authorization", "Bearer user"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.joined").value(true));

        mvc.perform(get("/api/contest/50/questions/101").header("Authorization", "Bearer user"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Two Sum"));

        mvc.perform(post("/api/contest/50/join").header("Authorization", "Bearer user"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.joined").value(true));
        verify(repo).join(50L, 10L);

        when(submitService.submit(eq(10L), eq("idem-1"), any(), eq(50L)))
                .thenReturn(ResponseEntity.accepted().location(URI.create("/api/judge/status/9"))
                        .body(Api.ok(Map.of("submitId", "9"))));
        mvc.perform(post("/api/contest/50/submit")
                        .header("Authorization", "Bearer user")
                        .header("Idempotency-Key", "idem-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"questionId\":\"101\",\"language\":\"python\",\"code\":\"print(1)\"}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.data.submitId").value("9"));

        mvc.perform(get("/api/contest/50/leaderboard").header("Authorization", "Bearer user"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/contest/50/leaderboard/admin").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk());

        when(repo.unfreeze(50L)).thenReturn(contest);
        mvc.perform(post("/api/contest/50/unfreeze").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk());
    }

    @Test
    void leaderboardJsonCachesSnapshotAndEvictsOnJoinAndUnfreeze() {
        Instant start = BASE.plusSeconds(60);
        Instant freeze = BASE.plusSeconds(120);
        Instant end = BASE.plusSeconds(300);
        var contest = new ContestRepository.Contest(88L, "Cache Cup", "Desc", start, freeze, end,
                end.plusSeconds(60), true, false, 1);
        when(repo.get(88L)).thenReturn(contest);
        when(repo.now()).thenReturn(start.plusSeconds(10));
        when(repo.problems(88L)).thenReturn(List.of(new Problem("101", 0, "A")));
        when(repo.participants(88L)).thenReturn(List.of(10L));
        when(repo.attempts(eq(contest), any())).thenReturn(List.of());
        when(repo.unfreeze(88L)).thenReturn(contest);

        byte[] first = service.leaderboardJson(88L, false, 1, 20);
        byte[] second = service.leaderboardJson(88L, false, 1, 20);
        assertSame(first, second);
        verify(repo, times(1)).participants(88L);

        service.join(88L, 10L);
        service.leaderboardJson(88L, false, 1, 20);
        verify(repo, times(2)).participants(88L);

        service.unfreeze(88L);
        service.leaderboardJson(88L, false, 1, 20);
        verify(repo, times(3)).participants(88L);
    }

    private static void assertBadRequest(Runnable action) {
        var error = assertThrows(ResponseStatusException.class, action::run);
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
    }
}
