package com.oj.judge;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.oj.common.Api;
import io.swagger.v3.oas.annotations.media.Schema;

public record SubmitCodeRequest(
        @Schema(description = Api.ID_DESCRIPTION + "。必须是已发布题目的 ID。", pattern = Api.ID_PATTERN,
                example = "1001", requiredMode = REQUIRED) String questionId,
        @Schema(description = "编程语言编码", allowableValues = {"java", "python", "c", "cpp", "go"},
                example = "java", requiredMode = REQUIRED) String language,
        @Schema(description = "非空白单文件源码，UTF-8 编码后最多 65,536 字节。",
                minLength = 1, maxLength = 65536, requiredMode = REQUIRED,
                example = "public class Main { public static void main(String[] args) { } }") String code) {
}
