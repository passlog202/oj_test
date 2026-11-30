package com.oj.judge;

import java.util.Arrays;

public enum Verdict {
    PENDING(0),
    JUDGING(1),
    ACCEPTED(2),
    WRONG_ANSWER(3),
    COMPILE_ERROR(4),
    RUNTIME_ERROR(5),
    TIME_LIMIT_EXCEEDED(6),
    MEMORY_LIMIT_EXCEEDED(7),
    SYSTEM_ERROR(8),
    OUTPUT_LIMIT_EXCEEDED(9),
    COMPILE_LIMIT_EXCEEDED(10);

    private final int value;

    Verdict(int value) {
        this.value = value;
    }

    public int value() {
        return value;
    }

    public static Verdict fromValue(int value) {
        return Arrays.stream(values()).filter(status -> status.value == value).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Unknown verdict"));
    }
}
