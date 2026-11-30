package com.oj.judge;

import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import com.oj.judge.ContestModels.Cell;
import com.oj.judge.ContestModels.CellState;
import com.oj.judge.ContestModels.Problem;
import com.oj.judge.ContestModels.Rank;

final class ContestLeaderboard {
    private static final int WRONG_ATTEMPT_PENALTY_MINUTES = 20;
    private static final Comparator<Score> ORDER = Comparator.comparingInt(Score::solved).reversed()
            .thenComparingLong(Score::penalty)
            .thenComparing(Score::lastAccepted, Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparingLong(Score::userId);

    private ContestLeaderboard() {
    }

    static List<Rank> rank(Instant start, Instant cutoff, List<Problem> problems, List<Long> participants,
                           List<Attempt> attempts, long offset, int size) {
        Map<Long, Map<Long, Result>> results = new HashMap<>();
        for (var attempt : attempts) {
            var byProblem = results.computeIfAbsent(attempt.userId(), ignored -> new HashMap<>());
            var result = byProblem.computeIfAbsent(attempt.questionId(), ignored -> new Result());
            if (cutoff != null && !attempt.submittedAt().isBefore(cutoff)) {
                result.frozen++;
            } else if (result.acceptedAt == null) {
                result.apply(attempt);
            }
        }
        var scores = participants.stream()
                .map(user -> score(user, start, results.getOrDefault(user, Map.of())))
                .sorted(ORDER).toList();
        int from = (int) Math.min(offset, scores.size());
        return IntStream.range(from, (int) Math.min((long) from + size, scores.size())).mapToObj(index -> {
            var score = scores.get(index);
            var cells = problems.stream().map(problem -> cell(problem.questionId(), start, score.results())).toList();
            return new Rank(index + 1, Long.toString(score.userId()), score.solved(), score.penalty(), cells);
        }).toList();
    }

    private static Score score(long user, Instant start, Map<Long, Result> results) {
        int solved = 0;
        long penalty = 0;
        Instant lastAccepted = null;
        for (var result : results.values()) {
            if (result.acceptedAt != null) {
                solved++;
                penalty += result.penalty(start);
                if (lastAccepted == null || result.acceptedAt.isAfter(lastAccepted)) {
                    lastAccepted = result.acceptedAt;
                }
            }
        }
        return new Score(user, solved, penalty, lastAccepted, results);
    }

    private static Cell cell(String question, Instant start, Map<Long, Result> results) {
        Result result = results.get(Long.parseLong(question));
        if (result == null) {
            return new Cell(question, CellState.UNSOLVED, 0, null, 0);
        }
        if (result.acceptedAt != null) {
            return new Cell(question, CellState.SOLVED, result.wrong, result.penalty(start), result.frozen);
        }
        var state = result.frozen > 0 ? CellState.PENDING_FROZEN : CellState.UNSOLVED;
        return new Cell(question, state, result.wrong, null, result.frozen);
    }

    record Attempt(long userId, long questionId, Instant submittedAt, int status) {
    }

    private record Score(long userId, int solved, long penalty, Instant lastAccepted, Map<Long, Result> results) {
    }

    private static final class Result {
        private Instant acceptedAt;
        private int wrong;
        private int frozen;

        void apply(Attempt attempt) {
            switch (Verdict.fromValue(attempt.status())) {
                case ACCEPTED -> acceptedAt = attempt.submittedAt();
                case WRONG_ANSWER, RUNTIME_ERROR, TIME_LIMIT_EXCEEDED, MEMORY_LIMIT_EXCEEDED,
                        OUTPUT_LIMIT_EXCEEDED -> wrong++;
                default -> {
                }
            }
        }

        long penalty(Instant start) {
            return Duration.between(start, acceptedAt).toMinutes() + WRONG_ATTEMPT_PENALTY_MINUTES * (long) wrong;
        }
    }
}
