package com.oj.common;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import io.swagger.v3.oas.annotations.media.Schema;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

public final class Api {
    public static final String ID_PATTERN = "^[1-9][0-9]{0,18}$";
    public static final String ID_DESCRIPTION = "正十进制字符串，无前导零，最大值为 9223372036854775807";

    private Api() {
    }

    public record Result<T>(
            @Schema(description = "业务码，0 表示成功") int code,
            @Schema(description = "响应说明") String message,
            @Schema(description = "响应数据，错误时可包含 reasonCode") T data) {
    }

    public static <T> Result<T> ok(T value) {
        return new Result<>(0, "ok", value);
    }

    public static Result<?> error(int status, String reason) {
        String message = HttpStatus.valueOf(status).getReasonPhrase();
        return new Result<>(status * 100, message, reason == null ? null : Map.of("reasonCode", reason));
    }

    public static long id(String text) {
        if (text == null || !text.matches(ID_PATTERN)) {
            throw badRequest();
        }
        try {
            return Long.parseLong(text);
        } catch (NumberFormatException exception) {
            throw badRequest();
        }
    }

    public static byte[] utf8(String text, int maxBytes) {
        if (text == null || !StandardCharsets.UTF_8.newEncoder().canEncode(text)) {
            throw badRequest();
        }
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > maxBytes) {
            throw badRequest();
        }
        return bytes;
    }

    public static ResponseStatusException badRequest() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    public static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    public static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
