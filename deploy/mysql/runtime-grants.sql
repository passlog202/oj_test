-- Apply as an administrator after all three schema migrations succeed.
GRANT SELECT, INSERT, UPDATE ON oj_user.`user` TO 'oj_user_app'@'%';

GRANT SELECT, INSERT, UPDATE ON oj_question.question TO 'oj_question_app'@'%';
GRANT SELECT, INSERT, UPDATE ON oj_question.question_draft_case_set TO 'oj_question_app'@'%';
GRANT SELECT, INSERT ON oj_question.question_revision TO 'oj_question_app'@'%';
GRANT SELECT, INSERT ON oj_question.question_stat_applied TO 'oj_question_app'@'%';

GRANT SELECT, INSERT, UPDATE, DELETE ON oj_judge.question_submit TO 'oj_judge_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON oj_judge.outbox TO 'oj_judge_app'@'%';
GRANT SELECT ON oj_judge.judge_language TO 'oj_judge_app'@'%';

GRANT SELECT, INSERT, UPDATE ON oj_judge.contest TO 'oj_judge_app'@'%';
GRANT SELECT, INSERT, UPDATE ON oj_judge.contest_question TO 'oj_judge_app'@'%';
GRANT SELECT, INSERT, UPDATE ON oj_judge.contest_participant TO 'oj_judge_app'@'%';

-- Remove schema-level runtime grants from existing V1 local deployments.
REVOKE IF EXISTS SELECT, INSERT, UPDATE, DELETE ON `oj\_user`.* FROM 'oj_user_app'@'%';
REVOKE IF EXISTS SELECT, INSERT, UPDATE, DELETE ON `oj\_question`.* FROM 'oj_question_app'@'%';
REVOKE IF EXISTS SELECT, INSERT, UPDATE, DELETE ON `oj\_judge`.* FROM 'oj_judge_app'@'%';
