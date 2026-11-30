package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.time.Instant;
import java.util.List;

import com.oj.judge.ContestLeaderboard.Attempt;
import com.oj.judge.ContestModels.CellState;
import com.oj.judge.ContestModels.Problem;
import com.oj.judge.ContestModels.Rank;
import com.oj.judge.ContestModels.State;
import com.oj.judge.ContestRepository.Contest;
import org.junit.jupiter.api.Test;

class ContestLeaderboardTest {
    private static final Instant START = Instant.parse("2026-01-01T12:00:00Z");
    private static final Instant FREEZE = START.plusSeconds(600);
    private static final Instant END = START.plusSeconds(1200);
    private static final Instant REVEAL = END.plusSeconds(60);
    private static final List<Problem> PROBLEMS = List.of(new Problem("100", 1, "A"));

    @Test
    void usesHalfOpenTimeBoundariesAndScheduledReveal() {
        var contest = new Contest(1, "Contest", "", START, FREEZE, END, REVEAL, true, false, 2);
        assertEquals(State.UPCOMING, contest.state(START.minusMillis(1)));
        assertEquals(State.RUNNING, contest.state(START));
        assertEquals(State.RUNNING, contest.state(FREEZE.minusMillis(1)));
        assertEquals(State.FROZEN, contest.state(FREEZE));
        assertEquals(State.FROZEN, contest.state(END.minusMillis(1)));
        assertEquals(State.ENDED, contest.state(END));
        assertEquals(State.ENDED, contest.state(REVEAL.minusMillis(1)));
        assertEquals(State.UNFROZEN, contest.state(REVEAL));
    }

    @Test
    void countsOnlyWrongAttemptsBeforeFirstAcceptanceAndSortsTiesByLastAcceptanceThenUser() {
        var rows = ContestLeaderboard.rank(START, null, PROBLEMS, List.of(6L, 5L, 4L, 3L, 2L), List.of(
                attempt(2, 5, Verdict.WRONG_ANSWER),
                attempt(2, 10, Verdict.COMPILE_ERROR),
                attempt(2, 20, Verdict.COMPILE_LIMIT_EXCEEDED),
                attempt(2, 30, Verdict.SYSTEM_ERROR),
                attempt(2, 40, Verdict.JUDGING),
                attempt(4, 80, Verdict.ACCEPTED),
                attempt(3, 100, Verdict.ACCEPTED),
                attempt(5, 100, Verdict.ACCEPTED),
                attempt(2, 210, Verdict.ACCEPTED),
                attempt(2, 240, Verdict.WRONG_ANSWER),
                attempt(2, 250, Verdict.ACCEPTED),
                attempt(6, 260, Verdict.WRONG_ANSWER)), 0, 20);
        assertEquals(List.of("4", "3", "5", "2", "6"), rows.stream().map(Rank::userId).toList());
        assertEquals(23, rows.get(3).totalPenaltyMinutes());
        assertEquals(1, rows.get(3).solvedCount());
        assertEquals(1, rows.get(3).problems().getFirst().wrongAttempts());
        assertEquals(0, rows.getLast().totalPenaltyMinutes());
    }

    @Test
    void masksEveryAttemptAtOrAfterFreezeRegardlessOfVerdict() {
        var users = List.of(2L, 3L, 10L);
        var attempts = List.of(
                attempt(2, 590, Verdict.ACCEPTED),
                attempt(3, 600, Verdict.ACCEPTED),
                attempt(2, 610, Verdict.WRONG_ANSWER),
                attempt(3, 620, Verdict.JUDGING));
        var rows = ContestLeaderboard.rank(START, FREEZE, PROBLEMS, users, attempts, 0, 20);
        var visible = rows.getFirst().problems().getFirst();
        assertEquals(CellState.SOLVED, visible.state());
        assertEquals(1, visible.frozenAttempts());
        var masked = rows.get(1).problems().getFirst();
        assertEquals(CellState.PENDING_FROZEN, masked.state());
        assertEquals(0, masked.wrongAttempts());
        assertEquals(2, masked.frozenAttempts());
        assertNull(masked.penaltyMinutes());
        assertEquals(0, rows.get(1).solvedCount());

        var revealed = ContestLeaderboard.rank(START, null, PROBLEMS, users, attempts, 1, 1).getFirst();
        assertEquals(2, revealed.rank());
        assertEquals("3", revealed.userId());
        assertEquals(10, revealed.totalPenaltyMinutes());
        assertEquals(0, revealed.problems().getFirst().frozenAttempts());
    }

    private static Attempt attempt(long user, long seconds, Verdict status) {
        return new Attempt(user, 100, START.plusSeconds(seconds), status.value());
    }
}
