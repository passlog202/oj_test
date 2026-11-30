-- Preflight both Question tables as documented in deploy/README.md.
ALTER TABLE question_draft_case_set
    ADD CONSTRAINT ck_draft_cases_java_memory CHECK (
        memory_limit_kib BETWEEN 65536 AND 262144
    );
