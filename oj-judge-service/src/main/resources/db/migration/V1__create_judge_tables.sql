CREATE TABLE question_submit (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    question_id BIGINT NOT NULL,
    question_revision_id BIGINT NOT NULL,
    language VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    image_digest VARCHAR(71) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    code MEDIUMTEXT NOT NULL,
    idempotency_key VARBINARY(64) NOT NULL,
    request_hash BINARY(32) NOT NULL,
    generation INT NOT NULL DEFAULT 1,
    status TINYINT NOT NULL DEFAULT 0,
    available_at DATETIME(3) NOT NULL,
    queue_deadline_at DATETIME(3) NOT NULL,
    lease_owner BINARY(16) NULL,
    lease_until DATETIME(3) NULL,
    judge_info JSON NULL,
    create_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    update_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_idempotency (user_id, idempotency_key),
    KEY idx_user_time (user_id, create_time, id),
    KEY idx_user_question_time (user_id, question_id, create_time, id),
    KEY idx_submit_time (create_time, id),
    KEY idx_question_status (question_id, status),
    KEY idx_status_lease (status, lease_until, id),
    KEY idx_status_available (status, available_at, id),
    KEY idx_status_queue_deadline (status, queue_deadline_at, id),
    CONSTRAINT ck_submit_reference_ids CHECK (user_id > 0 AND question_id > 0 AND question_revision_id > 0),
    CONSTRAINT ck_submit_code CHECK (OCTET_LENGTH(code) BETWEEN 1 AND 65536),
    CONSTRAINT ck_submit_key CHECK (OCTET_LENGTH(idempotency_key) BETWEEN 1 AND 64),
    CONSTRAINT ck_submit_generation CHECK (generation BETWEEN 1 AND 3),
    CONSTRAINT ck_submit_state CHECK (status BETWEEN 0 AND 10),
    CONSTRAINT ck_submit_schedule CHECK (queue_deadline_at > available_at),
    CONSTRAINT ck_submit_lease CHECK (
        (status = 1 AND lease_owner IS NOT NULL AND lease_until IS NOT NULL)
        OR (status <> 1 AND lease_owner IS NULL AND lease_until IS NULL)
    ),
    CONSTRAINT ck_submit_result CHECK (
        (status IN (0, 1) AND judge_info IS NULL)
        OR (status BETWEEN 2 AND 10 AND judge_info IS NOT NULL AND JSON_TYPE(judge_info) = 'OBJECT')
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE outbox (
    id BIGINT NOT NULL AUTO_INCREMENT,
    submit_id BIGINT NOT NULL,
    generation INT NOT NULL,
    event_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    payload JSON NOT NULL COMMENT 'immutable event body, publisher adds eventId from primary key',
    status TINYINT NOT NULL DEFAULT 0 COMMENT '0 ready, 1 sending, 2 sent, 3 canceled',
    available_at DATETIME(3) NOT NULL,
    publish_attempts INT NOT NULL DEFAULT 0,
    claim_token BINARY(16) NULL,
    claim_until DATETIME(3) NULL,
    recovery_count INT NOT NULL DEFAULT 0,
    sent_at DATETIME(3) NULL,
    next_reconcile_at DATETIME(3) NULL,
    applied_at DATETIME(3) NULL,
    create_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    update_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_outbox_event (event_type, submit_id, generation),
    KEY idx_outbox_submit (submit_id),
    KEY idx_outbox_available (status, available_at, id),
    KEY idx_outbox_claim (status, claim_until, id),
    KEY idx_outbox_reconcile (event_type, status, applied_at, next_reconcile_at, id),
    CONSTRAINT fk_outbox_submit FOREIGN KEY (submit_id) REFERENCES question_submit (id),
    CONSTRAINT ck_outbox_generation CHECK (generation BETWEEN 1 AND 3),
    CONSTRAINT ck_outbox_type CHECK (event_type IN ('JUDGE_SUBMIT', 'JUDGE_FINISHED')),
    CONSTRAINT ck_outbox_payload CHECK (JSON_TYPE(payload) = 'OBJECT'),
    CONSTRAINT ck_outbox_status CHECK (status BETWEEN 0 AND 3),
    CONSTRAINT ck_outbox_counters CHECK (publish_attempts >= 0 AND recovery_count >= 0),
    CONSTRAINT ck_outbox_claim CHECK (
        (status = 1 AND claim_token IS NOT NULL AND claim_until IS NOT NULL)
        OR (status <> 1 AND claim_token IS NULL AND claim_until IS NULL)
    ),
    CONSTRAINT ck_outbox_sent CHECK (status <> 2 OR sent_at IS NOT NULL),
    CONSTRAINT ck_outbox_reconcile CHECK (
        event_type = 'JUDGE_FINISHED' OR (next_reconcile_at IS NULL AND applied_at IS NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
