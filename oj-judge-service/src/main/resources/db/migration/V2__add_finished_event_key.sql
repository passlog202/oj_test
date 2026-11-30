-- Virtual and invisible keeps the V1 application column shape.
ALTER TABLE outbox
    ADD COLUMN finished_submit_id BIGINT GENERATED ALWAYS AS (
        CASE WHEN event_type = 'JUDGE_FINISHED' THEN submit_id ELSE NULL END
    ) VIRTUAL INVISIBLE,
    ALGORITHM=INPLACE,
    LOCK=NONE;
