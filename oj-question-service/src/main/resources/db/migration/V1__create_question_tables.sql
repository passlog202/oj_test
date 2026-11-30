CREATE TABLE question (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    title VARCHAR(512) NOT NULL,
    content MEDIUMTEXT NOT NULL,
    tags JSON NOT NULL,
    difficulty TINYINT NOT NULL,
    draft_version INT NOT NULL DEFAULT 1,
    publication_status TINYINT NOT NULL DEFAULT 0 COMMENT '0 draft, 1 published, 2 offline',
    published_revision_id BIGINT NULL,
    submit_num BIGINT NOT NULL DEFAULT 0,
    accepted_num BIGINT NOT NULL DEFAULT 0,
    create_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    update_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_question_public_list (publication_status, create_time, id),
    CONSTRAINT ck_question_user CHECK (user_id > 0),
    CONSTRAINT ck_question_tags CHECK (JSON_TYPE(tags) = 'ARRAY'),
    CONSTRAINT ck_question_difficulty CHECK (difficulty BETWEEN 0 AND 2),
    CONSTRAINT ck_question_draft_version CHECK (draft_version > 0),
    CONSTRAINT ck_question_publication CHECK (
        (publication_status = 0 AND published_revision_id IS NULL)
        OR (publication_status IN (1, 2) AND published_revision_id IS NOT NULL)
    ),
    CONSTRAINT ck_question_statistics CHECK (accepted_num >= 0 AND submit_num >= accepted_num)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE question_revision (
    id BIGINT NOT NULL AUTO_INCREMENT,
    question_id BIGINT NOT NULL,
    revision_no INT NOT NULL,
    source_draft_version INT NOT NULL,
    title VARCHAR(512) NOT NULL,
    content MEDIUMTEXT NOT NULL,
    tags JSON NOT NULL,
    difficulty TINYINT NOT NULL,
    case_manifest JSON NOT NULL,
    comparison_rule VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    time_limit_ms INT NOT NULL,
    memory_limit_kib INT NOT NULL,
    published_by BIGINT NOT NULL,
    published_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_revision_number (question_id, revision_no),
    UNIQUE KEY uk_revision_source (question_id, source_draft_version),
    KEY idx_revision_difficulty (difficulty, question_id, id),
    UNIQUE KEY uk_revision_owner (question_id, id),
    CONSTRAINT fk_revision_question FOREIGN KEY (question_id) REFERENCES question (id),
    CONSTRAINT ck_revision_numbers CHECK (revision_no > 0 AND source_draft_version > 0),
    CONSTRAINT ck_revision_tags CHECK (JSON_TYPE(tags) = 'ARRAY'),
    CONSTRAINT ck_revision_difficulty CHECK (difficulty BETWEEN 0 AND 2),
    CONSTRAINT ck_revision_cases CHECK (JSON_TYPE(case_manifest) = 'ARRAY' AND JSON_LENGTH(case_manifest) > 0),
    CONSTRAINT ck_revision_rule CHECK (comparison_rule = 'STANDARD_V1'),
    CONSTRAINT ck_revision_limits CHECK (time_limit_ms BETWEEN 1 AND 3000 AND memory_limit_kib > 0),
    CONSTRAINT ck_revision_actor CHECK (published_by > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE question
    ADD CONSTRAINT fk_question_published_revision FOREIGN KEY (id, published_revision_id)
        REFERENCES question_revision (question_id, id);

CREATE TABLE question_draft_case_set (
    question_id BIGINT NOT NULL,
    case_manifest JSON NOT NULL,
    time_limit_ms INT NOT NULL,
    memory_limit_kib INT NOT NULL,
    update_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (question_id),
    CONSTRAINT fk_draft_cases_question FOREIGN KEY (question_id) REFERENCES question (id),
    CONSTRAINT ck_draft_cases_manifest CHECK (JSON_TYPE(case_manifest) = 'ARRAY' AND JSON_LENGTH(case_manifest) > 0),
    CONSTRAINT ck_draft_cases_limits CHECK (time_limit_ms BETWEEN 1 AND 3000 AND memory_limit_kib > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE question_stat_applied (
    submit_id BIGINT NOT NULL,
    event_id BIGINT NOT NULL,
    question_id BIGINT NOT NULL,
    accepted TINYINT NOT NULL,
    processed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (submit_id),
    UNIQUE KEY uk_applied_event (event_id),
    KEY idx_stat_applied_question (question_id),
    CONSTRAINT fk_stat_question FOREIGN KEY (question_id) REFERENCES question (id),
    CONSTRAINT ck_stat_ids CHECK (submit_id > 0 AND event_id > 0),
    CONSTRAINT ck_stat_accepted CHECK (accepted IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
