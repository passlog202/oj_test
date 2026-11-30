CREATE TABLE `user` (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_account VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_password VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_name VARCHAR(100) NOT NULL,
    user_avatar VARCHAR(1024) NULL,
    user_profile VARCHAR(512) NULL,
    user_role VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'user',
    create_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    update_time DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    is_delete TINYINT NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_account (user_account),
    CONSTRAINT ck_user_role CHECK (user_role IN ('user', 'admin')),
    CONSTRAINT ck_user_deleted CHECK (is_delete IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
