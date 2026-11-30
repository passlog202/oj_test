package com.oj.judge;

import io.swagger.v3.oas.annotations.media.Schema;

public record Judgement(Verdict status, String reasonCode, String message, Integer passedCount, Integer totalCount,
                        Long time, Long memory) {
    static Judgement system(String reason) {
        return new Judgement(Verdict.SYSTEM_ERROR, reason, "Judging failed", null, null, null, null);
    }

    static Judgement result(Verdict status, int passed, int total, Long time, Long memory) {
        return new Judgement(status, status.name(), status.name(), passed, total, time, memory);
    }

    public Info info() {
        return new Info(reasonCode, message, passedCount, totalCount, time, memory);
    }

    public record Info(
            @Schema(description = "机器可读的判题原因码") String reasonCode,
            @Schema(description = "判题结果说明") String message,
            @Schema(description = "通过的用例数；系统错误时为空") Integer passedCount,
            @Schema(description = "总用例数；系统错误时为空") Integer totalCount,
            @Schema(description = "单个用例的最大耗时，单位为毫秒；未测得时为空") Long time,
            @Schema(description = "测得的峰值内存，单位为 KiB；未测得时为空") Long memory) {
    }
}
