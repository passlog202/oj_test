package com.oj.judge;

import java.nio.ByteBuffer;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Predicate;

import com.oj.common.Api;
import com.oj.common.Db;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;

@org.springframework.context.annotation.Profile("!distributed | judge")
@Repository
public class JudgeRepository {
    static final int OUTSTANDING_LIMIT = 1000;
    private static final int CLAIM_BATCH_LIMIT = 8;
    private static final String VIEW_COLUMNS = """
            SELECT id, user_id, question_id, status, language, judge_info, create_time, contest_id
            FROM question_submit
            """;
    private final ContestRepository contests;
    private final Db db;
    private final ObjectMapper json;

    public JudgeRepository(@Qualifier("judgeDb") Db db, ObjectMapper json, ContestRepository contests) {
        this.contests = contests;
        this.db = db;
        this.json = json;
    }

    Optional<Idempotent> existing(long user, byte[] key) {
        return db.sql().sql("""
                SELECT id, request_hash FROM question_submit WHERE user_id = :user AND idempotency_key = :key
                """).param("user", user).param("key", key).query(Idempotent.class).optional();
    }

    List<Language> languages() {
        return db.sql().sql("""
                SELECT code, display_name, toolchain_version, image_digest
                FROM judge_language WHERE enabled = 1 ORDER BY sort_order, code
                """).query(Language.class).list();
    }

    long insert(NewSubmission request, Predicate<String> acceptsDigest) {
        return db.transactions().execute(transaction -> {
            var digest = db.sql().sql("""
                    SELECT image_digest FROM judge_language WHERE code = :code AND enabled = 1 FOR SHARE
                    """).param("code", request.language()).query(String.class).optional()
                    .filter(acceptsDigest)
                    .orElseThrow(LanguageUnavailable::new);
            long revision = request.revisionId();
            LocalDateTime acceptedAt = null;
            if (request.contestId() != null) {
                var contest = contests.lockForAdmission(request.contestId());
                if (!contest.published()) {
                    throw Api.notFound();
                }
                if (!contests.joined(contest.id(), request.userId())) {
                    throw ContestService.forbidden("CONTEST_NOT_JOINED");
                }
                revision = contests.revision(contest.id(), request.questionId());
                var now = contests.now();
                if (now.isBefore(contest.startTime())) {
                    throw ContestService.forbidden("CONTEST_NOT_STARTED");
                }
                if (!now.isBefore(contest.endTime())) {
                    throw ContestService.forbidden("CONTEST_ENDED");
                }
                acceptedAt = ContestRepository.utc(now);
            }
            var key = new GeneratedKeyHolder();
            db.sql().sql("""
                    INSERT INTO question_submit
                        (user_id, question_id, question_revision_id, language, image_digest, code,
                         idempotency_key, request_hash, contest_id, create_time, available_at, queue_deadline_at)
                    VALUES (:user, :question, :revision, :language, :digest, :code, :key, :hash, :contest,
                            COALESCE(:acceptedAt, UTC_TIMESTAMP(3)), UTC_TIMESTAMP(3),
                            TIMESTAMPADD(MINUTE, 15, UTC_TIMESTAMP(3)))
                    """).param("user", request.userId()).param("question", request.questionId())
                    .param("revision", revision).param("language", request.language())
                    .param("contest", request.contestId()).param("acceptedAt", acceptedAt)
                    .param("digest", digest)
                    .param("code", request.code()).param("key", request.key()).param("hash", request.hash())
                    .update(key);
            long id = key.getKey().longValue();
            insertEvent(id, 1, "JUDGE_SUBMIT");
            return id;
        });
    }

    Optional<SubmissionView> view(long id) {
        return db.sql().sql(VIEW_COLUMNS + " WHERE id = :id").param("id", id).query(this::mapView).optional();
    }

    List<Progress> progress(Collection<Long> ids) {
        return db.sql().sql("""
                SELECT id, user_id, status, sandbox_accepted FROM question_submit WHERE id IN (:ids)
                """).param("ids", ids).query((row, index) -> {
                    var code = switch (row.getInt("status")) {
                        case 0 -> ProgressCode.QUEUED;
                        case 1 -> row.getBoolean("sandbox_accepted")
                                ? ProgressCode.SANDBOX_ACCEPTED : ProgressCode.DISPATCHING;
                        default -> ProgressCode.RESULT_READY;
                    };
                    return new Progress(row.getLong("id"), row.getLong("user_id"), code);
                }).list();
    }

    void markSandboxAccepted(Job job) {
        db.sql().sql("""
                UPDATE question_submit SET sandbox_accepted = TRUE, update_time = update_time
                WHERE id = :id AND status = 1 AND generation = :generation AND lease_owner = :owner
                    AND lease_until > UTC_TIMESTAMP(3) AND sandbox_accepted = FALSE
                """).param("id", job.id()).param("generation", job.generation()).param("owner", job.leaseOwner())
                .update();
    }

    List<SubmissionView> list(Long user, Long question, Integer status, int limit, long offset) {
        Map<String, Object> params = new LinkedHashMap<>();
        String where = buildFilter(user, question, status, params);
        return db.sql().sql(VIEW_COLUMNS + where + " ORDER BY create_time DESC, id DESC LIMIT :size OFFSET :offset")
                .params(params).param("size", limit).param("offset", offset).query(this::mapView).list();
    }

    long count(Long user, Long question, Integer status) {
        Map<String, Object> params = new LinkedHashMap<>();
        String where = buildFilter(user, question, status, params);
        return db.sql().sql("SELECT COUNT(*) FROM question_submit" + where)
                .params(params).query(Long.class).single();
    }

    long outstanding() {
        return db.sql().sql("""
                SELECT COUNT(*) FROM (
                    SELECT id FROM question_submit WHERE status IN (0, 1) LIMIT :limit
                ) active
                """).param("limit", OUTSTANDING_LIMIT).query(Long.class).single();
    }

    long oldestReadySeconds() {
        return db.sql().sql("""
                SELECT COALESCE((
                    SELECT TIMESTAMPDIFF(SECOND, available_at, UTC_TIMESTAMP(3))
                    FROM question_submit
                    WHERE status = 0 AND available_at <= UTC_TIMESTAMP(3)
                    ORDER BY available_at, id LIMIT 1
                ), 0)
                """).query(Long.class).single();
    }

    Optional<Job> claim() {
        var candidates = db.sql().sql("""
                SELECT submit_id, generation FROM outbox
                WHERE status = 0 AND event_type = 'JUDGE_SUBMIT' AND available_at <= UTC_TIMESTAMP(3)
                ORDER BY available_at, id LIMIT :limit
                """).param("limit", CLAIM_BATCH_LIMIT).query(Candidate.class).list();
        for (Candidate event : candidates) {
            var reserved = reserve(event.submitId(), event.generation(), true);
            if (reserved.isPresent()) {
                return reserved;
            }
        }
        return Optional.empty();
    }

    Optional<Job> claimDelivered(long submitId, int generation) {
        return reserve(submitId, generation, false);
    }

    private Optional<Job> reserve(long submitId, int generation, boolean localDispatch) {
        byte[] owner = uuidBytes(UUID.randomUUID());
        return db.transactions().execute(transaction -> {
            int changed = db.sql().sql("""
                    UPDATE question_submit SET status = 1, lease_owner = :owner, sandbox_accepted = FALSE,
                        lease_until = TIMESTAMPADD(SECOND, 90, UTC_TIMESTAMP(3))
                    WHERE id = :id AND generation = :generation AND status = 0
                        AND available_at <= UTC_TIMESTAMP(3) AND queue_deadline_at > UTC_TIMESTAMP(3)
                    """).param("owner", owner).param("id", submitId)
                    .param("generation", generation).update();
            if (changed != 1) {
                return Optional.empty();
            }
            int marked = localDispatch ? db.sql().sql("""
                    UPDATE outbox SET status = 2, sent_at = UTC_TIMESTAMP(3)
                    WHERE event_type = 'JUDGE_SUBMIT' AND submit_id = :id AND generation = :generation
                        AND status = 0
                    """).param("id", submitId).param("generation", generation).update() : 1;
            if (marked != 1) {
                transaction.setRollbackOnly();
                return Optional.empty();
            }
            return Optional.of(db.sql().sql("""
                    SELECT id, question_id, question_revision_id, generation, code, language, image_digest, lease_owner
                    FROM question_submit WHERE id = :id
                    """).param("id", submitId).query(Job.class).single());
        });
    }

    void finish(Job job, Judgement result) {
        db.transactions().executeWithoutResult(transaction -> {
            int changed = db.sql().sql("""
                    UPDATE question_submit SET status = :status, judge_info = :info,
                        lease_owner = NULL, lease_until = NULL
                    WHERE id = :id AND status = 1 AND generation = :generation AND lease_owner = :owner
                        AND lease_until > UTC_TIMESTAMP(3)
                    """).param("status", result.status().value()).param("info", json.writeValueAsString(result.info()))
                    .param("id", job.id()).param("generation", job.generation()).param("owner", job.leaseOwner())
                    .update();
            if (changed == 1 && result.status() != Verdict.SYSTEM_ERROR) {
                insertEvent(job.id(), job.generation(), "JUDGE_FINISHED");
            }
        });
    }

    void retry(Job job, int delay, boolean capacity, boolean expiredLease) {
        db.transactions().executeWithoutResult(transaction -> {
            String condition = expiredLease
                    ? " AND lease_until <= UTC_TIMESTAMP(3)" : " AND lease_until > UTC_TIMESTAMP(3)";
            JobClock clock = db.sql().sql("""
                    SELECT queue_deadline_at,
                           UTC_TIMESTAMP(3) AS db_now
                    FROM question_submit
                    WHERE id = :id AND generation = :generation AND lease_owner = :owner AND status = 1
                    """ + condition + " FOR UPDATE").param("id", job.id()).param("generation", job.generation())
                    .param("owner", job.leaseOwner()).query(JobClock.class).optional().orElse(null);
            if (clock == null) {
                return;
            }
            if (!capacity && job.generation() >= 3) {
                systemError(job.id(), job.generation(), "RETRY_EXHAUSTED");
                return;
            }
            LocalDateTime ready = clock.dbNow().plusSeconds(delay);
            if (!ready.isBefore(clock.queueDeadlineAt())) {
                systemError(job.id(), job.generation(), "QUEUE_TIMEOUT");
                return;
            }
            int next = capacity ? job.generation() : job.generation() + 1;
            db.sql().sql("""
                    UPDATE question_submit SET status = 0, generation = :generation, available_at = :ready,
                        lease_owner = NULL, lease_until = NULL, sandbox_accepted = FALSE WHERE id = :id
                    """).param("generation", next).param("ready", ready).param("id", job.id()).update();
            if (capacity) {
                int marked = db.sql().sql("""
                        UPDATE outbox SET status = 0, available_at = :ready, sent_at = NULL,
                            claim_token = NULL, claim_until = NULL
                        WHERE event_type = 'JUDGE_SUBMIT' AND submit_id = :id AND generation = :generation
                        """).param("ready", ready).param("id", job.id()).param("generation", next).update();
                if (marked != 1) {
                    throw new IllegalStateException("Missing dispatch event");
                }
            } else {
                insertEvent(job.id(), next, "JUDGE_SUBMIT");
            }
        });
    }

    List<Job> expiredLeases() {
        return db.sql().sql("""
                SELECT id, question_id, question_revision_id, generation, code, language, image_digest, lease_owner
                FROM question_submit WHERE status = 1 AND lease_until <= UTC_TIMESTAMP(3)
                ORDER BY lease_until, id LIMIT 20
                """).query(Job.class).list();
    }

    void expireQueues() {
        var expired = db.sql().sql("""
                SELECT id, generation FROM question_submit
                WHERE status = 0 AND queue_deadline_at <= UTC_TIMESTAMP(3)
                ORDER BY queue_deadline_at, id LIMIT 20
                """).query(Expired.class).list();
        for (Expired item : expired) {
            db.transactions().executeWithoutResult(transaction -> {
                int changed = db.sql().sql("""
                        UPDATE question_submit SET status = 8, judge_info = :info
                        WHERE id = :id AND generation = :generation AND status = 0
                            AND queue_deadline_at <= UTC_TIMESTAMP(3)
                        """).param("info", json.writeValueAsString(Judgement.system("QUEUE_TIMEOUT").info()))
                        .param("id", item.id()).param("generation", item.generation()).update();
                if (changed == 1) {
                    cancelEvent(item.id(), item.generation());
                }
            });
        }
    }

    List<StatisticsEvent> pendingStats() {
        return db.sql().sql("""
                SELECT o.id, o.submit_id, q.question_id, q.status
                FROM outbox o JOIN question_submit q ON q.id = o.submit_id
                WHERE o.event_type = 'JUDGE_FINISHED' AND o.status = 0 AND o.available_at <= UTC_TIMESTAMP(3)
                ORDER BY o.available_at, o.id LIMIT 20
                """).query(StatisticsEvent.class).list();
    }

    void statApplied(long id) {
        db.sql().sql("""
                UPDATE outbox SET status = 2, sent_at = UTC_TIMESTAMP(3), applied_at = UTC_TIMESTAMP(3)
                WHERE id = :id AND event_type = 'JUDGE_FINISHED' AND status = 0
                """).param("id", id).update();
    }

    void deferStat(long id) {
        db.sql().sql("""
                UPDATE outbox SET available_at = TIMESTAMPADD(SECOND, 30, UTC_TIMESTAMP(3)),
                    publish_attempts = publish_attempts + 1
                WHERE id = :id AND event_type = 'JUDGE_FINISHED' AND status = 0
                """).param("id", id).update();
    }

    Optional<PublishClaim> claimForBroker() {
        var events = db.sql().sql("""
                SELECT o.id, o.submit_id, o.generation, o.event_type, o.publish_attempts,
                       q.question_id, q.status AS verdict
                FROM outbox o JOIN question_submit q ON q.id = o.submit_id
                WHERE ((o.status = 0 AND o.available_at <= UTC_TIMESTAMP(3))
                       OR (o.status = 1 AND o.claim_until <= UTC_TIMESTAMP(3)))
                  AND (o.event_type = 'JUDGE_FINISHED'
                       OR (q.status = 0 AND q.generation = o.generation
                           AND q.available_at <= UTC_TIMESTAMP(3) AND q.queue_deadline_at > UTC_TIMESTAMP(3)))
                ORDER BY o.available_at, o.id LIMIT :limit
                """).param("limit", CLAIM_BATCH_LIMIT).query(BrokerEvent.class).list();
        for (BrokerEvent selected : events) {
            byte[] token = uuidBytes(UUID.randomUUID());
            int changed = db.sql().sql("""
                    UPDATE outbox SET status = 1, claim_token = :token,
                        claim_until = TIMESTAMPADD(SECOND, 30, UTC_TIMESTAMP(3)),
                        publish_attempts = publish_attempts + 1
                    WHERE id = :id AND ((status = 0 AND available_at <= UTC_TIMESTAMP(3))
                                        OR (status = 1 AND claim_until <= UTC_TIMESTAMP(3)))
                    """).param("id", selected.id()).param("token", token).update();
            if (changed == 1) {
                return Optional.of(new PublishClaim(selected, token));
            }
        }
        return Optional.empty();
    }

    void confirmBroker(PublishClaim claim, boolean sent) {
        if (sent) {
            db.sql().sql("""
                    UPDATE outbox SET status = 2, sent_at = UTC_TIMESTAMP(3),
                        claim_token = NULL, claim_until = NULL,
                        next_reconcile_at = CASE WHEN event_type = 'JUDGE_FINISHED' AND applied_at IS NULL
                            THEN TIMESTAMPADD(SECOND, 30, UTC_TIMESTAMP(3)) ELSE NULL END
                    WHERE id = :id AND status = 1 AND claim_token = :token
                    """).param("id", claim.event().id()).param("token", claim.token()).update();
        } else {
            int delay = switch (claim.event().publishAttempts()) {
                case 0 -> 5;
                case 1 -> 30;
                case 2 -> 300;
                default -> 1800;
            };
            db.sql().sql("""
                    UPDATE outbox SET status = 0, claim_token = NULL, claim_until = NULL,
                        available_at = TIMESTAMPADD(SECOND, :delay, UTC_TIMESTAMP(3))
                    WHERE id = :id AND status = 1 AND claim_token = :token
                    """).param("id", claim.event().id()).param("token", claim.token()).param("delay", delay).update();
        }
    }

    Optional<BrokerEvent> brokerEvent(long id) {
        return db.sql().sql("""
                SELECT o.id, o.submit_id, o.generation, o.event_type, o.publish_attempts,
                       q.question_id, q.status AS verdict
                FROM outbox o JOIN question_submit q ON q.id = o.submit_id WHERE o.id = :id
                """).param("id", id).query(BrokerEvent.class).optional();
    }

    void brokerStatisticsApplied(long id) {
        db.sql().sql("""
                UPDATE outbox SET applied_at = COALESCE(applied_at, UTC_TIMESTAMP(3)), next_reconcile_at = NULL
                WHERE id = :id AND event_type = 'JUDGE_FINISHED'
                """).param("id", id).update();
    }

    List<StatisticsEvent> statisticsToReconcile() {
        return db.sql().sql("""
                SELECT o.id, o.submit_id, q.question_id, q.status
                FROM outbox o JOIN question_submit q ON q.id = o.submit_id
                WHERE o.event_type = 'JUDGE_FINISHED' AND o.status = 2 AND o.applied_at IS NULL
                  AND o.next_reconcile_at <= UTC_TIMESTAMP(3)
                ORDER BY o.next_reconcile_at, o.id LIMIT 20
                """).query(StatisticsEvent.class).list();
    }

    void republishStatistics(long id) {
        db.sql().sql("""
                UPDATE outbox SET status = 0, available_at = UTC_TIMESTAMP(3),
                    sent_at = NULL, next_reconcile_at = NULL
                WHERE id = :id AND event_type = 'JUDGE_FINISHED' AND status = 2 AND applied_at IS NULL
                """).param("id", id).update();
    }

    void recoverBrokerDispatches() {
        var candidates = db.sql().sql("""
                SELECT o.submit_id, o.generation
                FROM outbox o JOIN question_submit q ON q.id = o.submit_id
                WHERE o.event_type = 'JUDGE_SUBMIT' AND o.status = 2 AND o.recovery_count = 0
                  AND o.sent_at <= TIMESTAMPADD(MINUTE, -5, UTC_TIMESTAMP(3))
                  AND q.status = 0 AND q.generation = o.generation
                  AND q.queue_deadline_at > UTC_TIMESTAMP(3)
                  AND q.available_at <= TIMESTAMPADD(MINUTE, -5, UTC_TIMESTAMP(3))
                ORDER BY q.available_at, q.id LIMIT 20
                """).query(Candidate.class).list();
        for (var candidate : candidates) {
            db.transactions().executeWithoutResult(transaction -> {
                var stillWaiting = db.sql().sql("""
                        SELECT id FROM question_submit
                        WHERE id = :id AND status = 0 AND generation = :generation
                          AND queue_deadline_at > UTC_TIMESTAMP(3)
                          AND available_at <= TIMESTAMPADD(MINUTE, -5, UTC_TIMESTAMP(3))
                        FOR UPDATE
                        """).param("id", candidate.submitId()).param("generation", candidate.generation())
                        .query(Long.class).optional();
                if (stillWaiting.isPresent()) {
                    db.sql().sql("""
                            UPDATE outbox SET status = 0, available_at = UTC_TIMESTAMP(3),
                                sent_at = NULL, recovery_count = 1
                            WHERE submit_id = :id AND generation = :generation AND event_type = 'JUDGE_SUBMIT'
                                AND status = 2 AND recovery_count = 0
                                AND sent_at <= TIMESTAMPADD(MINUTE, -5, UTC_TIMESTAMP(3))
                            """).param("id", candidate.submitId()).param("generation", candidate.generation())
                            .update();
                }
            });
        }
    }

    private void systemError(long id, int generation, String reason) {
        db.sql().sql("""
                UPDATE question_submit SET status = 8, judge_info = :info, lease_owner = NULL, lease_until = NULL
                WHERE id = :id
                """).param("id", id).param("info", json.writeValueAsString(Judgement.system(reason).info())).update();
        cancelEvent(id, generation);
    }

    private void cancelEvent(long id, int generation) {
        db.sql().sql("""
                UPDATE outbox SET status = 3, claim_token = NULL, claim_until = NULL
                WHERE event_type = 'JUDGE_SUBMIT' AND submit_id = :id AND generation = :generation
                """).param("id", id).param("generation", generation).update();
    }

    private void insertEvent(long id, int generation, String type) {
        // Only practice submissions generate a terminal event for public question statistics.
        db.sql().sql("""
                INSERT INTO outbox (submit_id, generation, event_type, payload, available_at)
                SELECT id, :generation, :event,
                       JSON_OBJECT('schemaVersion', 1, 'submitId', CAST(id AS CHAR), 'generation', :generation),
                       CASE WHEN :event = 'JUDGE_SUBMIT' THEN available_at ELSE UTC_TIMESTAMP(3) END
                FROM question_submit WHERE id = :id AND (:event = 'JUDGE_SUBMIT' OR contest_id IS NULL)
                """).param("id", id).param("generation", generation).param("event", type).update();
    }

    private SubmissionView mapView(ResultSet row, int index) throws SQLException {
        String raw = row.getString("judge_info");
        var judgeInfo = raw == null ? null : json.readValue(raw, Judgement.Info.class);
        return new SubmissionView(row.getString("id"), row.getLong("user_id"), row.getString("question_id"),
                Verdict.fromValue(row.getInt("status")), row.getString("language"), judgeInfo,
                row.getObject("create_time", LocalDateTime.class).toInstant(ZoneOffset.UTC).toString(),
                row.getString("contest_id"));
    }

    private static String buildFilter(Long user, Long question, Integer status, Map<String, Object> params) {
        var clauses = new StringBuilder();
        if (user != null) {
            clauses.append(clauses.isEmpty() ? " WHERE " : " AND ").append("user_id = :user");
            params.put("user", user);
        }
        if (question != null) {
            clauses.append(clauses.isEmpty() ? " WHERE " : " AND ").append("question_id = :question");
            params.put("question", question);
        }
        if (status != null) {
            clauses.append(clauses.isEmpty() ? " WHERE " : " AND ").append("status = :status");
            params.put("status", status);
        }
        return clauses.toString();
    }

    private static byte[] uuidBytes(UUID uuid) {
        return ByteBuffer.allocate(16).putLong(uuid.getMostSignificantBits())
                .putLong(uuid.getLeastSignificantBits()).array();
    }

    public record NewSubmission(long userId, long questionId, long revisionId, String language, String code,
                                byte[] key, byte[] hash, Long contestId) {
    }

    record Language(String code, String displayName, String toolchainVersion, String imageDigest) {
    }

    static final class LanguageUnavailable extends RuntimeException {
    }

    record Idempotent(long id, byte[] requestHash) {
    }

    enum ProgressCode {
        QUEUED, DISPATCHING, SANDBOX_ACCEPTED, RESULT_READY
    }

    record Progress(long id, long userId, ProgressCode code) {
    }

    public record SubmissionView(String submitId, long userId, String questionId, Verdict status, String language,
                                 Judgement.Info judgeInfo, String createdAt, String contestId) {
    }

    public record Job(long id, long questionId, long questionRevisionId, int generation, String code,
                      String language, String imageDigest, byte[] leaseOwner) {
    }

    record StatisticsEvent(long id, long submitId, long questionId, int status) {
    }

    record BrokerEvent(long id, long submitId, int generation, String eventType, int publishAttempts,
                       long questionId, int verdict) {
    }

    record PublishClaim(BrokerEvent event, byte[] token) {
    }

    private record Candidate(long submitId, int generation) {
    }

    private record Expired(long id, int generation) {
    }

    private record JobClock(LocalDateTime queueDeadlineAt, LocalDateTime dbNow) {
    }
}
