package com.oj.common;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

public final class GatewayHeaders {
    public static final String TOKEN = "X-Gateway-Token";
    public static final String USER = "X-User-Id";
    public static final String ROLE = "X-User-Role";

    private GatewayHeaders() {
    }

    public static boolean trusted(String expected, String actual) {
        return expected.length() >= 32 && actual != null && MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8), actual.getBytes(StandardCharsets.UTF_8));
    }
}
