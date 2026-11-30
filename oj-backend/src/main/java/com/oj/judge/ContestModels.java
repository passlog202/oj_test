package com.oj.judge;

import java.time.Instant;
import java.util.List;

final class ContestModels {
    private ContestModels() {
    }

    enum State {
        DRAFT, UPCOMING, RUNNING, FROZEN, ENDED, UNFROZEN
    }

    record CreateRequest(String title, String description, Instant startTime, Instant freezeTime, Instant endTime,
                         Instant unfreezeTime, List<String> questionIds) {
    }

    record PublishRequest(int expectedVersion) {
    }

    record Summary(String id, String title, Instant startTime, Instant freezeTime, Instant endTime,
                   Instant unfreezeTime, State state, int version) {
    }

    record Detail(Summary contest, String description, Instant serverTime, boolean joined, List<Problem> problems) {
    }

    record Problem(String questionId, int displayOrder, String title) {
    }

    record Page<T>(List<T> records, long total, int current, int pageSize) {
    }

    record Leaderboard(State state, Instant serverTime, boolean masked, List<Rank> records,
                       long total, int current, int pageSize) {
    }

    record Rank(int rank, String userId, int solvedCount, long totalPenaltyMinutes, List<Cell> problems) {
    }

    enum CellState {
        UNSOLVED, SOLVED, PENDING_FROZEN
    }

    record Cell(String questionId, CellState state, int wrongAttempts, Long penaltyMinutes, int frozenAttempts) {
    }
}
