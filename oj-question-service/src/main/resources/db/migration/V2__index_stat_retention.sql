ALTER TABLE question_stat_applied
    ADD KEY idx_stat_processed (processed_at, submit_id),
    ALGORITHM=INPLACE,
    LOCK=NONE;
