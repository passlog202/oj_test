-- Existing DRAFT, PUBLISHED and OFFLINE rows start their version counter at zero.
ALTER TABLE question
    ADD COLUMN publication_version INT UNSIGNED NOT NULL DEFAULT 0,
    ALGORITHM=INSTANT;
