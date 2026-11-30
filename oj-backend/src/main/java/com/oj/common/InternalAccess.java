package com.oj.common;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class InternalAccess {
    private final String token;
    private final String previousToken;

    public InternalAccess(@Value("${OJ_INTERNAL_TOKEN:}") String token,
                          @Value("${OJ_INTERNAL_PREVIOUS_TOKEN:}") String previousToken) {
        this.token = token;
        this.previousToken = previousToken;
    }

    public void require(String presented) {
        if (!GatewayHeaders.trusted(token, presented) && !GatewayHeaders.trusted(previousToken, presented)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
    }
}
