-- Existing duplicates must be reconciled before applying this migration.
ALTER TABLE outbox
    ADD UNIQUE KEY uk_outbox_finished_submit (finished_submit_id),
    ALGORITHM=INPLACE,
    LOCK=NONE;
