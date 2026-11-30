package com.oj.judge;

import java.nio.charset.StandardCharsets;
import java.util.List;

import com.oj.question.QuestionService;

final class JudgingRules {
    private JudgingRules() {
    }

    static Judgement compare(SandboxClient.CaseResult[] results, List<QuestionService.CaseText> expected) {
        if (results == null || results.length == 0 || results.length != expected.size()) {
            throw new IllegalArgumentException("Invalid number of case results");
        }
        Verdict firstFailure = Verdict.ACCEPTED;
        int passed = 0;
        int outputBytes = 0;
        long time = 0;
        Long memory = 0L;
        for (int i = 0; i < results.length; i++) {
            var item = results[i];
            validate(i, item);
            if (item.output() != null) {
                outputBytes += item.output().getBytes(StandardCharsets.UTF_8).length;
                if (outputBytes > 1024 * 1024) {
                    throw new IllegalArgumentException("Case outputs exceed batch limit");
                }
            }
            var result = verdict(item, expected.get(i).expectedOutput());
            if (result == Verdict.ACCEPTED) {
                passed++;
            } else if (firstFailure == Verdict.ACCEPTED) {
                firstFailure = result;
            }
            time = Math.max(time, item.timeMs());
            memory = memory == null || item.memoryKiB() == null
                    ? null : Math.max(memory, item.memoryKiB());
        }
        return Judgement.result(firstFailure, passed, results.length, time, memory);
    }

    private static void validate(int index, SandboxClient.CaseResult result) {
        if (result == null || result.index() == null || result.index() != index
                || result.timeMs() == null || result.timeMs() < 0 || result.terminationReason() == null
                || (result.memoryKiB() != null && result.memoryKiB() < 0)
                || (!"EXITED".equals(result.terminationReason()) && result.output() != null)
                || ("EXITED".equals(result.terminationReason()) && result.exitCode() == null)
                || (result.output() != null
                    && (!StandardCharsets.UTF_8.newEncoder().canEncode(result.output())
                    || result.output().getBytes(StandardCharsets.UTF_8).length > 65536))) {
            throw new IllegalArgumentException("Malformed case result");
        }
    }

    private static Verdict verdict(SandboxClient.CaseResult item, String expected) {
        return switch (item.terminationReason()) {
            case "TIMEOUT" -> Verdict.TIME_LIMIT_EXCEEDED;
            case "OOM" -> Verdict.MEMORY_LIMIT_EXCEEDED;
            case "OUTPUT_LIMIT" -> Verdict.OUTPUT_LIMIT_EXCEEDED;
            case "INVALID_OUTPUT" -> Verdict.WRONG_ANSWER;
            case "EXITED" -> {
                if (item.exitCode() != 0) {
                    yield Verdict.RUNTIME_ERROR;
                }
                if (item.output() == null) {
                    throw new IllegalArgumentException("Successful process did not return output");
                }
                yield normalize(expected).equals(normalize(item.output())) ? Verdict.ACCEPTED : Verdict.WRONG_ANSWER;
            }
            default -> throw new IllegalArgumentException("Unknown case termination reason");
        };
    }

    private static String normalize(String text) {
        String canonical = text.replace("\r\n", "\n").replaceAll("[ \t]+(?=\n|$)", "");
        return canonical.endsWith("\n") ? canonical.substring(0, canonical.length() - 1) : canonical;
    }
}
