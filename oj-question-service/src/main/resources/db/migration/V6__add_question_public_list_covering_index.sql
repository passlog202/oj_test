ALTER TABLE question
    ADD KEY idx_question_public_list_cover (
        publication_status,
        create_time,
        id,
        published_revision_id,
        submit_num,
        accepted_num
    );
