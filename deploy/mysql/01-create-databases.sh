#!/bin/sh
# This file may be sourced by the MySQL image entrypoint.
oj_check_password() {
    case "$1" in
        ''|*[!0123456789abcdefABCDEF]*) return 1 ;;
    esac
    [ "${#1}" -ge 32 ] && [ "${#1}" -le 128 ]
}

oj_init_mysql() {
    oj_seen_credentials="|"
    for oj_credential in "${MYSQL_ROOT_PASSWORD:-}" \
        "${OJ_USER_MIGRATION_PASSWORD:-}" "${OJ_USER_APP_PASSWORD:-}" \
        "${OJ_QUESTION_MIGRATION_PASSWORD:-}" "${OJ_QUESTION_APP_PASSWORD:-}" \
        "${OJ_JUDGE_MIGRATION_PASSWORD:-}" "${OJ_JUDGE_APP_PASSWORD:-}"; do
        if ! oj_check_password "$oj_credential"; then
            echo "Set all database passwords to 32-128 hex characters before first startup." >&2
            return 1
        fi
        case "$oj_seen_credentials" in
            *"|$oj_credential|"*)
                echo "Use a different password for each database account." >&2
                return 1
                ;;
        esac
        oj_seen_credentials="$oj_seen_credentials$oj_credential|"
    done
    unset oj_seen_credentials

    MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=socket --user=root <<SQL
CREATE DATABASE oj_user CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE oj_question CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE oj_judge CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER 'oj_user_migration'@'%' IDENTIFIED BY '$OJ_USER_MIGRATION_PASSWORD';
CREATE USER 'oj_user_app'@'%' IDENTIFIED BY '$OJ_USER_APP_PASSWORD';
CREATE USER 'oj_question_migration'@'%' IDENTIFIED BY '$OJ_QUESTION_MIGRATION_PASSWORD';
CREATE USER 'oj_question_app'@'%' IDENTIFIED BY '$OJ_QUESTION_APP_PASSWORD';
CREATE USER 'oj_judge_migration'@'%' IDENTIFIED BY '$OJ_JUDGE_MIGRATION_PASSWORD';
CREATE USER 'oj_judge_app'@'%' IDENTIFIED BY '$OJ_JUDGE_APP_PASSWORD';

GRANT ALL PRIVILEGES ON \`oj\\_user\`.* TO 'oj_user_migration'@'%';
GRANT ALL PRIVILEGES ON \`oj\\_question\`.* TO 'oj_question_migration'@'%';
GRANT ALL PRIVILEGES ON \`oj\\_judge\`.* TO 'oj_judge_migration'@'%';
SQL
}

oj_init_mysql || exit 1
unset oj_credential
