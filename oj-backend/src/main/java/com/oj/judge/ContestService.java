package com.oj.judge;

import java.time.Instant;
import java.util.HashSet;
import java.util.List;

import com.oj.common.Api;
import com.oj.common.Db;
import com.oj.judge.ContestModels.CreateRequest;
import com.oj.judge.ContestModels.Detail;
import com.oj.judge.ContestModels.Leaderboard;
import com.oj.judge.ContestModels.Page;
import com.oj.judge.ContestModels.State;
import com.oj.judge.ContestModels.Summary;
import com.oj.question.QuestionPort;
import com.oj.question.QuestionService.ContestStatement;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Profile("!distributed | judge")
@Service
class ContestService {
    private static final int MAX_QUESTIONS = 20;
    private static final Instant MIN_DATE = Instant.parse("1000-01-01T00:00:00Z");
    private static final Instant MAX_DATE = Instant.parse("9999-12-31T23:59:59.999Z");
    private final ContestRepository contests;
    private final QuestionPort questions;
    private final TransactionTemplate snapshots;

    ContestService(ContestRepository contests, QuestionPort questions, @Qualifier("judgeDb") Db db) {
        this.contests = contests;
        this.questions = questions;
        snapshots = new TransactionTemplate(db.transactions().getTransactionManager());
        snapshots.setReadOnly(true);
        snapshots.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
    }

    Summary create(long creator, CreateRequest request) {
        Api.utf8(request.title(), 255);
        if (request.title().isBlank() || request.questionIds() == null
                || request.questionIds().isEmpty() || request.questionIds().size() > MAX_QUESTIONS) {
            throw Api.badRequest();
        }
        if (request.description() != null) {
            Api.utf8(request.description(), 16000);
        }
        var ids = request.questionIds().stream().map(Api::id).toList();
        if (new HashSet<>(ids).size() != ids.size()) {
            throw Api.badRequest();
        }
        var start = request.startTime();
        var end = request.endTime();
        var freeze = request.freezeTime();
        var unfreeze = request.unfreezeTime();
        if (!validTimestamp(start) || !validTimestamp(end) || !start.isBefore(end)
                || freeze != null && (!validTimestamp(freeze) || !start.isBefore(freeze) || freeze.isAfter(end))
                || unfreeze != null && (!validTimestamp(unfreeze) || freeze == null || unfreeze.isBefore(end))) {
            throw Api.badRequest();
        }
        if (!start.isAfter(contests.now())) {
            throw Api.conflict("CONTEST_START_IN_PAST");
        }
        return contests.get(contests.create(creator, request, ids)).summary(contests.now());
    }

    Summary publish(long id, int expectedVersion) {
        if (expectedVersion < 1) {
            throw Api.badRequest();
        }
        var contest = contests.get(id);
        if (contest.version() != expectedVersion || contest.published()
                || !contests.now().isBefore(contest.startTime())) {
            throw Api.conflict("CONTEST_NOT_PUBLISHABLE");
        }
        var statements = contests.questionIds(id).stream().map(questions::contestStatement).toList();
        contests.publish(id, expectedVersion, statements);
        return contests.get(id).summary(contests.now());
    }

    Summary unfreeze(long id) {
        return contests.unfreeze(id).summary(contests.now());
    }

    Page<Summary> list(boolean drafts, int current, int size) {
        long offset = offset(current, size);
        return snapshots.execute(transaction -> {
            var now = contests.now();
            var rows = contests.list(drafts, size, offset).stream().map(contest -> contest.summary(now)).toList();
            return new Page<>(rows, contests.count(drafts), current, size);
        });
    }

    Detail detail(long id, long user, boolean admin) {
        return snapshots.execute(transaction -> {
            var contest = contests.get(id);
            if (!admin && !contest.published()) {
                throw Api.notFound();
            }
            var now = contests.now();
            boolean visible = admin || !now.isBefore(contest.startTime());
            return new Detail(contest.summary(now), contest.description(), now, contests.joined(id, user),
                    visible ? contests.problems(id) : List.of());
        });
    }

    ContestStatement statement(long id, long question) {
        var contest = contests.get(id);
        if (!contest.published() || contests.now().isBefore(contest.startTime())) {
            throw Api.notFound();
        }
        return contests.statement(id, question).orElseThrow(Api::notFound);
    }

    void join(long id, long user) {
        contests.join(id, user);
    }

    Leaderboard leaderboard(long id, boolean admin, int current, int size) {
        long offset = offset(current, size);
        return snapshots.execute(transaction -> {
            var contest = contests.get(id);
            if (!contest.published()) {
                throw Api.notFound();
            }
            var now = contests.now();
            var state = contest.state(now);
            boolean masked = !admin && contest.freezeTime() != null && !now.isBefore(contest.freezeTime())
                    && state != State.UNFROZEN;
            var cutoff = masked ? contest.freezeTime() : null;
            var problems = state == State.UPCOMING && !admin ? List.<ContestModels.Problem>of()
                    : contests.problems(id);
            var users = contests.participants(id);
            var records = ContestLeaderboard.rank(contest.startTime(), cutoff, problems, users,
                    contests.attempts(contest, now), offset, size);
            return new Leaderboard(state, now, masked, records, users.size(), current, size);
        });
    }

    static ResponseStatusException forbidden(String reason) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, reason);
    }

    private static long offset(int page, int size) {
        if (page < 1 || size < 1 || size > 100) {
            throw Api.badRequest();
        }
        return (page - 1L) * size;
    }

    private static boolean validTimestamp(Instant value) {
        return value != null && !value.isBefore(MIN_DATE) && !value.isAfter(MAX_DATE)
                && value.getNano() % 1_000_000 == 0;
    }
}
