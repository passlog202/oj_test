package com.oj.judge;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import com.oj.common.Api;
import com.oj.common.Db;
import com.oj.judge.ContestModels.CreateRequest;
import com.oj.judge.ContestModels.State;
import com.oj.judge.ContestModels.Summary;
import com.oj.question.QuestionService.ContestStatement;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;

@Profile("!distributed | judge")
@Repository
class ContestRepository {
    private static final String COLUMNS = """
            SELECT id, title, description, start_time, freeze_time, end_time, unfreeze_time,
                published, unfrozen, version FROM contest
            """;
    private final Db db;
    private final ObjectMapper json;

    ContestRepository(@Qualifier("judgeDb") Db db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    long create(long creator, CreateRequest value, List<Long> questions) {
        return db.transactions().execute(transaction -> {
            var key = new GeneratedKeyHolder();
            db.sql().sql("""
                    INSERT INTO contest
                        (title, description, start_time, freeze_time, end_time, unfreeze_time, created_by)
                    VALUES (:title, :description, :start, :freeze, :end, :unfreeze, :creator)
                    """).param("title", value.title().strip())
                    .param("description", value.description() == null ? "" : value.description())
                    .param("start", utc(value.startTime())).param("freeze", utc(value.freezeTime()))
                    .param("end", utc(value.endTime())).param("unfreeze", utc(value.unfreezeTime()))
                    .param("creator", creator).update(key);
            long id = key.getKey().longValue();
            for (int index = 0; index < questions.size(); index++) {
                db.sql().sql("""
                        INSERT INTO contest_question (contest_id, question_id, display_order)
                        VALUES (:id, :question, :position)
                        """).param("id", id).param("question", questions.get(index))
                        .param("position", index + 1).update();
            }
            return id;
        });
    }

    Contest get(long id) {
        return find(id, "");
    }

    Contest lockForAdmission(long id) {
        return find(id, " FOR SHARE");
    }

    private Contest find(long id, String lock) {
        return db.sql().sql(COLUMNS + " WHERE id = :id" + lock)
                .param("id", id).query(ContestRepository::mapContest).optional().orElseThrow(Api::notFound);
    }

    List<Contest> list(boolean includeDrafts, int limit, long offset) {
        String visibility = includeDrafts ? "" : " WHERE published = 1";
        return db.sql().sql(COLUMNS + visibility + " ORDER BY start_time DESC, id DESC LIMIT :limit OFFSET :offset")
                .param("limit", limit).param("offset", offset).query(ContestRepository::mapContest).list();
    }

    long count(boolean includeDrafts) {
        return db.sql().sql("SELECT COUNT(*) FROM contest" + (includeDrafts ? "" : " WHERE published = 1"))
                .query(Long.class).single();
    }

    List<Long> questionIds(long id) {
        return db.sql().sql("""
                SELECT question_id FROM contest_question WHERE contest_id = :id ORDER BY display_order
                """).param("id", id).query(Long.class).list();
    }

    List<ContestModels.Problem> problems(long id) {
        return db.sql().sql("""
                SELECT question_id, display_order, statement->>'$.title' AS title
                FROM contest_question WHERE contest_id = :id ORDER BY display_order
                """).param("id", id).query((row, index) -> new ContestModels.Problem(
                Long.toString(row.getLong("question_id")), row.getInt("display_order"), row.getString("title"))).list();
    }

    Optional<ContestStatement> statement(long id, long question) {
        return db.sql().sql("""
                SELECT statement FROM contest_question WHERE contest_id = :id AND question_id = :question
                    AND revision_id IS NOT NULL
                """).param("id", id).param("question", question).query(String.class).optional()
                .map(value -> json.readValue(value, ContestStatement.class));
    }

    long revision(long id, long question) {
        return db.sql().sql("""
                SELECT revision_id FROM contest_question WHERE contest_id = :id AND question_id = :question
                    AND revision_id IS NOT NULL
                """).param("id", id).param("question", question).query(Long.class).optional()
                .orElseThrow(Api::notFound);
    }

    void publish(long id, int expectedVersion, List<ContestStatement> statements) {
        db.transactions().executeWithoutResult(transaction -> {
            // Check the publish time after acquiring the lock.
            find(id, " FOR UPDATE");
            int changed = db.sql().sql("""
                    UPDATE contest SET published = 1, version = version + 1
                    WHERE id = :id AND version = :version AND published = 0 AND start_time > UTC_TIMESTAMP(3)
                    """).param("id", id).param("version", expectedVersion).update();
            if (changed != 1) {
                throw Api.conflict("CONTEST_NOT_PUBLISHABLE");
            }
            for (var statement : statements) {
                db.sql().sql("""
                        UPDATE contest_question SET revision_id = :revision, statement = :statement
                        WHERE contest_id = :id AND question_id = :question
                        """).param("revision", Api.id(statement.revisionId()))
                        .param("statement", json.writeValueAsString(statement))
                        .param("id", id).param("question", Api.id(statement.questionId())).update();
            }
        });
    }

    Contest unfreeze(long id) {
        return db.transactions().execute(transaction -> {
            var contest = find(id, " FOR UPDATE");
            if (!contest.published()) {
                throw Api.notFound();
            }
            Instant now = now();
            if (contest.state(now) == State.UNFROZEN) {
                return contest;
            }
            if (contest.freezeTime() == null || now.isBefore(contest.endTime())) {
                throw Api.conflict("CONTEST_NOT_READY_TO_UNFREEZE");
            }
            db.sql().sql("UPDATE contest SET unfrozen = 1, version = version + 1 WHERE id = :id")
                    .param("id", id).update();
            return get(id);
        });
    }

    void join(long id, long user) {
        db.transactions().executeWithoutResult(transaction -> {
            var contest = lockForAdmission(id);
            if (!contest.published()) {
                throw Api.notFound();
            }
            if (joined(id, user)) {
                return;
            }
            Instant now = now();
            if (!now.isBefore(contest.endTime())) {
                throw ContestService.forbidden("CONTEST_ENDED");
            }
            db.sql().sql("""
                    INSERT INTO contest_participant (contest_id, user_id, joined_at)
                    VALUES (:id, :user, :now) ON DUPLICATE KEY UPDATE joined_at = joined_at
                    """).param("id", id).param("user", user).param("now", utc(now)).update();
        });
    }

    boolean joined(long id, long user) {
        return db.sql().sql("SELECT 1 FROM contest_participant WHERE contest_id = :id AND user_id = :user")
                .param("id", id).param("user", user).query(Integer.class).optional().isPresent();
    }

    List<Long> participants(long id) {
        return db.sql().sql("SELECT user_id FROM contest_participant WHERE contest_id = :id")
                .param("id", id).query(Long.class).list();
    }

    List<ContestLeaderboard.Attempt> attempts(Contest contest, Instant now) {
        return db.sql().sql("""
                SELECT user_id, question_id, create_time, status FROM question_submit
                WHERE contest_id = :id AND create_time >= :start AND create_time < :end AND create_time <= :now
                ORDER BY create_time, id
                """).param("id", contest.id()).param("start", utc(contest.startTime()))
                .param("end", utc(contest.endTime())).param("now", utc(now))
                .query((row, index) -> new ContestLeaderboard.Attempt(row.getLong("user_id"),
                        row.getLong("question_id"), instant(row, "create_time"), row.getInt("status"))).list();
    }

    Instant now() {
        return db.sql().sql("SELECT UTC_TIMESTAMP(3)").query(LocalDateTime.class).single().toInstant(ZoneOffset.UTC);
    }

    static LocalDateTime utc(Instant timestamp) {
        return timestamp == null ? null : LocalDateTime.ofInstant(timestamp, ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        var value = row.getObject(column, LocalDateTime.class);
        return value == null ? null : value.toInstant(ZoneOffset.UTC);
    }

    private static Contest mapContest(ResultSet row, int index) throws SQLException {
        return new Contest(row.getLong("id"), row.getString("title"), row.getString("description"),
                instant(row, "start_time"), instant(row, "freeze_time"), instant(row, "end_time"),
                instant(row, "unfreeze_time"), row.getBoolean("published"), row.getBoolean("unfrozen"),
                row.getInt("version"));
    }

    record Contest(long id, String title, String description, Instant startTime, Instant freezeTime, Instant endTime,
                   Instant unfreezeTime, boolean published, boolean unfrozen, int version) {
        State state(Instant now) {
            if (!published) {
                return State.DRAFT;
            }
            if (now.isBefore(startTime)) {
                return State.UPCOMING;
            }
            if (!now.isBefore(endTime)) {
                boolean revealed = unfrozen || unfreezeTime != null && !now.isBefore(unfreezeTime);
                return revealed ? State.UNFROZEN : State.ENDED;
            }
            return freezeTime != null && !now.isBefore(freezeTime) ? State.FROZEN : State.RUNNING;
        }

        Summary summary(Instant now) {
            return new Summary(Long.toString(id), title, startTime, freezeTime, endTime, unfreezeTime,
                    state(now), version);
        }
    }
}
