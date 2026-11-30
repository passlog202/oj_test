-- Preserve published snapshots. If validation fails, reconcile legacy rows before retrying.
ALTER TABLE question_revision
    ADD CONSTRAINT ck_revision_java_memory CHECK (
        memory_limit_kib BETWEEN 65536 AND 262144
    );
