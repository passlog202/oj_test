package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import com.oj.common.Db;
import com.oj.judge.ContestModels.CellState;
import com.oj.judge.ContestModels.CreateRequest;
import com.oj.question.QuestionService.ContestStatement;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import tools.jackson.databind.ObjectMapper;

@EnabledIfEnvironmentVariable(named = "OJ_JUDGE_MYSQL_TEST", matches = "1")
class JudgeRepositoryMysqlTest {
    private static final long USER = 801;
    private static final long QUESTION = 802;
    private static final long REVISION = 803;
    private static final Judgement ACCEPTED = Judgement.result(Verdict.ACCEPTED, 1, 1, 1L, 65536L);
    private static final Judgement WRONG = Judgement.result(Verdict.WRONG_ANSWER, 0, 1, 1L, 65536L);

    @Test
    void ordinaryRetryAdvancesGenerationAndStopsAtBudget() {
        inDatabase((db, judge, contests) -> {
            long id = submit(judge, null);
            for (int generation = 1; generation <= 3; generation++) {
                var job = claim(judge, id);
                assertEquals(generation, job.generation());
                judge.retry(job, 5, false, false);
                if (generation < 3) {
                    assertState(db, id, 0, generation + 1);
                    assertTrue(isDelayed(db, id));
                    assertEquals(new Event("JUDGE_SUBMIT", generation + 1, 0), events(db, id).getLast());
                    assertTrue(judge.claim().isEmpty());
                    makeReady(db, id);
                }
            }
            assertState(db, id, 8, 3);
            assertEquals("RETRY_EXHAUSTED", judge.view(id).orElseThrow().judgeInfo().reasonCode());
            assertEquals(List.of(new Event("JUDGE_SUBMIT", 1, 2),
                    new Event("JUDGE_SUBMIT", 2, 2), new Event("JUDGE_SUBMIT", 3, 3)), events(db, id));
        });
    }

    @Test
    void capacityReschedulesSameEventAndRejectsPreviousLeaseOwner() {
        inDatabase((db, judge, contests) -> {
            long id = submit(judge, null);
            assertEquals(JudgeRepository.ProgressCode.QUEUED, judge.progress(List.of(id)).getFirst().code());
            var first = claim(judge, id);
            assertEquals(JudgeRepository.ProgressCode.DISPATCHING, judge.progress(List.of(id)).getFirst().code());
            judge.markSandboxAccepted(first);
            assertEquals(JudgeRepository.ProgressCode.SANDBOX_ACCEPTED, judge.progress(List.of(id)).getFirst().code());
            judge.retry(first, 5, true, false);
            assertEquals(JudgeRepository.ProgressCode.QUEUED, judge.progress(List.of(id)).getFirst().code());
            assertState(db, id, 0, 1);
            assertTrue(isDelayed(db, id));
            assertEquals(List.of(new Event("JUDGE_SUBMIT", 1, 0)), events(db, id));
            assertTrue(db.sql().sql("SELECT sent_at IS NULL FROM outbox WHERE submit_id = :id")
                    .param("id", id).query(Boolean.class).single());
            makeReady(db, id);
            var second = claim(judge, id);
            assertFalse(Arrays.equals(first.leaseOwner(), second.leaseOwner()));
            judge.markSandboxAccepted(first);
            assertEquals(JudgeRepository.ProgressCode.DISPATCHING, judge.progress(List.of(id)).getFirst().code());
            judge.markSandboxAccepted(second);
            assertEquals(JudgeRepository.ProgressCode.SANDBOX_ACCEPTED, judge.progress(List.of(id)).getFirst().code());
            judge.finish(first, WRONG);
            assertState(db, id, 1, 1);
            assertEquals(List.of(new Event("JUDGE_SUBMIT", 1, 2)), events(db, id));
            judge.finish(second, ACCEPTED);
            judge.finish(first, WRONG);
            judge.finish(second, WRONG);
            assertState(db, id, 2, 1);
            assertEquals(JudgeRepository.ProgressCode.RESULT_READY, judge.progress(List.of(id)).getFirst().code());
            assertEquals("ACCEPTED", judge.view(id).orElseThrow().judgeInfo().reasonCode());
            assertEquals(List.of(new Event("JUDGE_FINISHED", 1, 0), new Event("JUDGE_SUBMIT", 1, 2)),
                    events(db, id));
        });
    }

    @Test
    void expiredLeaseCannotWriteAndRecoveryIgnoresEarlierGeneration() {
        inDatabase((db, judge, contests) -> {
            long id = submit(judge, null);
            var first = claim(judge, id);
            db.sql().sql("UPDATE question_submit SET lease_until = UTC_TIMESTAMP(3) WHERE id = :id")
                    .param("id", id).update();
            judge.finish(first, WRONG);
            assertState(db, id, 1, 1);
            assertNull(judge.view(id).orElseThrow().judgeInfo());
            var expired = judge.expiredLeases();
            assertEquals(List.of(id), expired.stream().map(JudgeRepository.Job::id).toList());
            judge.retry(expired.getFirst(), 0, false, true);
            var current = claim(judge, id);
            assertEquals(2, current.generation());
            judge.finish(first, WRONG);
            assertState(db, id, 1, 2);
            assertEquals(2, events(db, id).size());
            judge.finish(current, ACCEPTED);
            assertState(db, id, 2, 2);
            assertEquals(new Event("JUDGE_FINISHED", 2, 0), events(db, id).getFirst());
        });
    }

    @Test
    void retryPastQueueDeadlineCancelsCurrentDispatch() {
        inDatabase((db, judge, contests) -> {
            long id = submit(judge, null);
            var job = claim(judge, id);
            judge.retry(job, 901, true, false);
            assertState(db, id, 8, 1);
            assertEquals("QUEUE_TIMEOUT", judge.view(id).orElseThrow().judgeInfo().reasonCode());
            assertEquals(List.of(new Event("JUDGE_SUBMIT", 1, 3)), events(db, id));
        });
    }

    @Test
    void acceptanceWrittenAfterFreezeStillUsesTheOriginalSubmissionTime() {
        inDatabase((db, judge, contests) -> {
            var now = contests.now();
            var request = new CreateRequest("Freeze regression", "", now.plusSeconds(30), now.plusSeconds(60),
                    now.plusSeconds(120), null, List.of(Long.toString(QUESTION)));
            long contest = contests.create(USER, request, List.of(QUESTION));
            contests.publish(contest, 1, List.of(new ContestStatement(Long.toString(QUESTION),
                    Long.toString(REVISION), "Echo", "Echo the input", 1000, 65536)));
            contests.join(contest, USER);
            db.sql().sql("""
                    UPDATE contest SET start_time = TIMESTAMPADD(SECOND, -10, UTC_TIMESTAMP(3)),
                        freeze_time = TIMESTAMPADD(SECOND, -1, UTC_TIMESTAMP(3)) WHERE id = :id
                    """).param("id", contest).update();
            long id = submit(judge, contest);
            // Place the already accepted test submission one millisecond before freeze, then finish it after freeze.
            db.sql().sql("""
                    UPDATE question_submit s JOIN contest c ON c.id = s.contest_id
                    SET s.create_time = TIMESTAMPADD(MICROSECOND, -1000, c.freeze_time) WHERE s.id = :id
                    """).param("id", id).update();
            var job = claim(judge, id);
            var service = new ContestService(contests, null, db);
            var before = service.leaderboard(contest, false, 1, 10);
            assertTrue(before.masked());
            assertEquals(0, before.records().getFirst().solvedCount());
            judge.finish(job, ACCEPTED);
            service.evictBoard(contest);
            var after = service.leaderboard(contest, false, 1, 10);
            assertTrue(after.masked());
            var rank = after.records().getFirst();
            assertEquals(1, rank.solvedCount());
            assertEquals(CellState.SOLVED, rank.problems().getFirst().state());
            assertEquals(0, rank.problems().getFirst().frozenAttempts());
            assertEquals(List.of(new Event("JUDGE_SUBMIT", 1, 2)), events(db, id));
        });
    }

    private static long submit(JudgeRepository judge, Long contest) {
        byte[] key = UUID.randomUUID().toString().getBytes(StandardCharsets.US_ASCII);
        return judge.insert(new JudgeRepository.NewSubmission(USER, QUESTION, REVISION,
                "python", "print('fixture')", key, new byte[32], contest), digest -> true);
    }

    private static JudgeRepository.Job claim(JudgeRepository judge, long id) {
        var job = judge.claim().orElseThrow();
        assertEquals(id, job.id());
        return job;
    }

    private static boolean isDelayed(Db db, long id) {
        return db.sql().sql("""
                SELECT s.available_at > UTC_TIMESTAMP(3) AND s.available_at = o.available_at
                FROM question_submit s JOIN outbox o ON o.submit_id = s.id AND o.generation = s.generation
                WHERE s.id = :id AND o.event_type = 'JUDGE_SUBMIT'
                """).param("id", id).query(Boolean.class).single();
    }

    private static void makeReady(Db db, long id) {
        db.sql().sql("""
                UPDATE question_submit s JOIN outbox o ON o.submit_id = s.id AND o.generation = s.generation
                SET s.available_at = UTC_TIMESTAMP(3), o.available_at = UTC_TIMESTAMP(3)
                WHERE s.id = :id AND o.event_type = 'JUDGE_SUBMIT'
                """).param("id", id).update();
    }

    private static void assertState(Db db, long id, int status, int generation) {
        var state = db.sql().sql("""
                SELECT status, generation, lease_owner IS NOT NULL AS leased, lease_until IS NOT NULL AS timed
                FROM question_submit WHERE id = :id
                """).param("id", id).query(State.class).single();
        assertEquals(new State(status, generation, status == 1, status == 1), state);
    }

    private static List<Event> events(Db db, long id) {
        return db.sql().sql("""
                SELECT event_type, generation, status FROM outbox WHERE submit_id = :id
                ORDER BY event_type, generation
                """).param("id", id).query(Event.class).list();
    }

    private static void inDatabase(DatabaseCheck action) {
        String port = System.getenv("OJ_MYSQL_PORT");
        assertTrue(port != null && port.matches("[0-9]{1,5}"));
        try (var db = new Db("oj_judge", "jdbc:mysql://127.0.0.1:" + port,
                "sslMode=DISABLED&allowPublicKeyRetrieval=true",
                "oj_judge_app", System.getenv("OJ_JUDGE_APP_PASSWORD"), 4)) {
            var json = new ObjectMapper();
            var contests = new ContestRepository(db, json);
            db.transactions().executeWithoutResult(transaction -> {
                action.run(db, new JudgeRepository(db, json, contests), contests);
                transaction.setRollbackOnly();
            });
        }
    }

    @FunctionalInterface
    private interface DatabaseCheck {
        void run(Db db, JudgeRepository judge, ContestRepository contests);
    }

    private record State(int status, int generation, boolean leased, boolean timed) {
    }

    private record Event(String eventType, int generation, int status) {
    }
}
