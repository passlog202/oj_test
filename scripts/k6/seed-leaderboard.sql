-- Use an isolated performance database and a new published contest with exactly one question.
-- Set @contest_id and @image_digest in the same MySQL session before sourcing this file.
START TRANSACTION;

INSERT INTO contest_participant (contest_id, user_id, joined_at)
WITH RECURSIVE sequence AS (
    SELECT 1 AS n
    UNION ALL SELECT n + 1 FROM sequence WHERE n < 160
)
SELECT c.id, 800000 + n, c.start_time
FROM contest c CROSS JOIN sequence
WHERE c.id = @contest_id AND c.published = 1;

INSERT INTO question_submit
    (user_id, question_id, question_revision_id, language, image_digest, code, idempotency_key,
     request_hash, status, judge_info, available_at, queue_deadline_at, create_time, contest_id)
WITH RECURSIVE attempt AS (
    SELECT 1 AS n
    UNION ALL SELECT n + 1 FROM attempt WHERE n < 24
)
SELECT p.user_id, q.question_id, q.revision_id, 'python', @image_digest, 'fixture',
    CONCAT('k6-', p.contest_id, '-', attempt.n), UNHEX(SHA2(CONCAT(p.user_id, '-', attempt.n), 256)),
    IF(attempt.n >= 1 + MOD(p.user_id, 24), 2, 3), JSON_OBJECT(),
    c.start_time, TIMESTAMPADD(MINUTE, 15, c.start_time),
    TIMESTAMPADD(MICROSECOND, 1000 * (attempt.n * 160 + MOD(p.user_id, 160)), c.start_time), p.contest_id
FROM contest_participant p
JOIN contest_question q ON q.contest_id = p.contest_id
JOIN contest c ON c.id = p.contest_id
CROSS JOIN attempt
WHERE p.contest_id = @contest_id;

COMMIT;
