CREATE TABLE judge_language (
    code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    display_name VARCHAR(64) NOT NULL,
    sort_order SMALLINT UNSIGNED NOT NULL,
    enabled TINYINT UNSIGNED NOT NULL DEFAULT 0,
    image_digest VARCHAR(71) CHARACTER SET ascii COLLATE ascii_bin,
    toolchain_version VARCHAR(64),
    PRIMARY KEY (code),
    CONSTRAINT ck_judge_language_enabled CHECK (enabled IN (0, 1)),
    CONSTRAINT ck_judge_language_digest CHECK (
        image_digest IS NULL OR REGEXP_LIKE(image_digest, '^sha256:[0-9a-f]{64}$', 'c')
    ),
    CONSTRAINT ck_judge_language_configured CHECK (
        enabled = 0 OR (
            image_digest IS NOT NULL AND toolchain_version IS NOT NULL AND TRIM(toolchain_version) <> ''
        )
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO judge_language (code, display_name, sort_order) VALUES
    ('java', 'Java', 10),
    ('python', 'Python', 20),
    ('c', 'C', 30),
    ('cpp', 'C++', 40),
    ('go', 'Go', 50);
