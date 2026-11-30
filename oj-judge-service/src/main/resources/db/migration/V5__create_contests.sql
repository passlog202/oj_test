CREATE TABLE contest (
    id BIGINT NOT NULL AUTO_INCREMENT,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    start_time DATETIME(3) NOT NULL,
    freeze_time DATETIME(3) NULL,
    end_time DATETIME(3) NOT NULL,
    unfreeze_time DATETIME(3) NULL,
    published BOOLEAN NOT NULL DEFAULT FALSE,
    unfrozen BOOLEAN NOT NULL DEFAULT FALSE,
    version INT NOT NULL DEFAULT 1,
    created_by BIGINT NOT NULL,
    PRIMARY KEY (id),
    KEY idx_contest_published_start (published, start_time, id),
    CHECK (start_time < end_time),
    CHECK (freeze_time IS NULL OR (start_time < freeze_time AND freeze_time <= end_time)),
    CHECK (unfreeze_time IS NULL OR (freeze_time IS NOT NULL AND end_time <= unfreeze_time))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE contest_question (
    contest_id BIGINT NOT NULL,
    question_id BIGINT NOT NULL,
    display_order INT NOT NULL,
    revision_id BIGINT NULL,
    statement JSON NULL,
    PRIMARY KEY (contest_id, question_id),
    UNIQUE KEY uk_contest_display_order (contest_id, display_order),
    FOREIGN KEY (contest_id) REFERENCES contest (id),
    CHECK ((revision_id IS NULL) = (statement IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE contest_participant (
    contest_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    joined_at DATETIME(3) NOT NULL,
    PRIMARY KEY (contest_id, user_id),
    FOREIGN KEY (contest_id) REFERENCES contest (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE question_submit
    ADD COLUMN contest_id BIGINT NULL,
    ADD KEY idx_contest_attempts (contest_id, create_time, id),
    ADD FOREIGN KEY (contest_id, question_id) REFERENCES contest_question (contest_id, question_id),
    ADD FOREIGN KEY (contest_id, user_id) REFERENCES contest_participant (contest_id, user_id);
