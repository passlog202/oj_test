package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;

import com.oj.question.QuestionService;
import org.junit.jupiter.api.Test;

class JudgingRulesTest {
    @Test
    void acceptsStandardLineNormalization() {
        var cases = List.of(new QuestionService.CaseText("", "42\n"));
        var output = new SandboxClient.CaseResult[] {
            new SandboxClient.CaseResult(0, "EXITED", 0, "42 \t\r\n", 10L, null)
        };
        var result = JudgingRules.compare(output, cases);
        assertEquals(Verdict.ACCEPTED, result.status());
        assertEquals(1, result.passedCount());
    }

    @Test
    void usesFirstFailureAndCountsAllPassedCases() {
        var cases = List.of(new QuestionService.CaseText("", "ok"),
                new QuestionService.CaseText("", "ok"), new QuestionService.CaseText("", "ok"));
        var output = new SandboxClient.CaseResult[] {
            new SandboxClient.CaseResult(0, "EXITED", 0, "wrong", 10L, 10_240L),
            new SandboxClient.CaseResult(1, "TIMEOUT", null, null, 20L, 8_192L),
            new SandboxClient.CaseResult(2, "EXITED", 0, "ok", 5L, 7_168L)
        };
        var result = JudgingRules.compare(output, cases);
        assertEquals(Verdict.WRONG_ANSWER, result.status());
        assertEquals(1, result.passedCount());
        assertEquals(3, result.totalCount());
        assertEquals(20L, result.time());
        assertEquals(10_240L, result.memory());

        output[2] = new SandboxClient.CaseResult(2, "EXITED", 0, "ok", 5L, null);
        var missing = JudgingRules.compare(output, cases);
        assertEquals(20L, missing.time());
        assertNull(missing.memory());
    }

    @Test
    void rejectsCaseResultWithWrongIndex() {
        var cases = List.of(new QuestionService.CaseText("", "ok"));
        var output = new SandboxClient.CaseResult[] {
            new SandboxClient.CaseResult(1, "EXITED", 0, "ok", 10L, null)
        };
        assertThrows(IllegalArgumentException.class, () -> JudgingRules.compare(output, cases));
    }
}
