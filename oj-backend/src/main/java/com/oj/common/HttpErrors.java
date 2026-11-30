package com.oj.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
public class HttpErrors {
    private static final Logger LOG = LoggerFactory.getLogger(HttpErrors.class);

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Api.Result<?>> status(ResponseStatusException exception) {
        int status = exception.getStatusCode().value();
        var response = ResponseEntity.status(status).headers(exception.getHeaders());
        if ((status == 429 || status == 503) && !exception.getHeaders().containsHeader("Retry-After")) {
            response.header("Retry-After", "1");
        }
        return response.body(Api.error(status, exception.getReason()));
    }

    @ExceptionHandler({
        MissingRequestHeaderException.class,
        MethodArgumentTypeMismatchException.class
    })
    ResponseEntity<Api.Result<?>> malformed() {
        return ResponseEntity.badRequest().body(Api.error(400, null));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<Api.Result<?>> body(HttpMessageNotReadableException exception) {
        for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
            if (cause instanceof RequestBoundary.PayloadLimitException) {
                return ResponseEntity.status(413).body(Api.error(413, null));
            }
        }
        return malformed();
    }

    @ExceptionHandler(RuntimeException.class)
    ResponseEntity<Api.Result<?>> unexpected(RuntimeException exception) {
        LOG.error("Request failed, type={}", exception.getClass().getSimpleName());
        return ResponseEntity.status(500).body(Api.error(500, null));
    }

    @ExceptionHandler(DataAccessResourceFailureException.class)
    ResponseEntity<Api.Result<?>> unavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header("Retry-After", "1").body(Api.error(503, null));
    }
}
