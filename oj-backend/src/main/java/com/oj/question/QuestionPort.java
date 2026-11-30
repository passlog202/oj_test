package com.oj.question;

import java.util.List;

public interface QuestionPort {
    long publishedRevision(long questionId);

    QuestionService.ContestStatement contestStatement(long questionId);

    QuestionService.ExecutionSpec executionSpec(long questionId, long revisionId);

    void applyStatistics(long submitId, long eventId, long questionId, boolean accepted);

    List<String> appliedIds(List<Long> ids);
}
