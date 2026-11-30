package com.oj.common;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.regex.Pattern;

import org.slf4j.MDC;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

@Component
public class RequestBoundary extends OncePerRequestFilter {
    private static final Pattern HEALTH_ROUTE =
            Pattern.compile("/actuator/health(?:/liveness|/readiness|/worker)?");
    private static final Pattern INTERNAL_ROUTE = Pattern.compile(
            "/inner/question/(?:[1-9][0-9]{0,18}/(?:published-revision|contest-statement"
                    + "|revisions/[1-9][0-9]{0,18}(?:/cases)?)"
                    + "|stat-applied(?:/lookup)?)");
    private final ObjectMapper json;
    private final String gatewayToken;

    public RequestBoundary(ObjectMapper json, Environment env) {
        this.json = json;
        gatewayToken = env.matchesProfiles("distributed & !gateway")
                ? env.getRequiredProperty("OJ_GATEWAY_TOKEN") : null;
        if (gatewayToken != null && gatewayToken.length() < 32) {
            throw new IllegalArgumentException("OJ_GATEWAY_TOKEN must be at least 32 characters");
        }
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String traceId = UUID.randomUUID().toString();
        response.setHeader("X-Trace-Id", traceId);
        try (var ignored = MDC.putCloseable("traceId", traceId)) {
            if (HEALTH_ROUTE.matcher(request.getRequestURI()).matches()) {
                if ("GET".equals(request.getMethod()) && isLoopback(request.getRemoteAddr())) {
                    chain.doFilter(request, response);
                } else {
                    deny(response, 404);
                }
                return;
            }
            if (gatewayToken != null && !INTERNAL_ROUTE.matcher(request.getRequestURI()).matches()
                    && !GatewayHeaders.trusted(gatewayToken, request.getHeader(GatewayHeaders.TOKEN))) {
                deny(response, 401);
                return;
            }
            int maximum = request.getRequestURI().matches("/api/question/[1-9][0-9]{0,18}/draft/cases")
                    ? 16 * 1024 * 1024 : 2 * 1024 * 1024;
            if (request.getContentLengthLong() > maximum) {
                deny(response, 413);
                return;
            }
            if ("POST".equals(request.getMethod()) || "PUT".equals(request.getMethod())) {
                chain.doFilter(new CappedRequest(request, maximum), response);
            } else {
                chain.doFilter(request, response);
            }
        }
    }

    private static boolean isLoopback(String address) {
        return "127.0.0.1".equals(address) || "::1".equals(address) || "0:0:0:0:0:0:0:1".equals(address);
    }

    private void deny(HttpServletResponse response, int status) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.getOutputStream().write(json.writeValueAsBytes(Api.error(status, null)));
    }

    private static final class CappedRequest extends HttpServletRequestWrapper {
        private final int maximum;
        private ServletInputStream stream;

        private CappedRequest(HttpServletRequest request, int maximum) {
            super(request);
            this.maximum = maximum;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            if (stream == null) {
                stream = new LimitedStream(super.getInputStream(), maximum);
            }
            return stream;
        }

        @Override
        public BufferedReader getReader() throws IOException {
            return new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8));
        }
    }

    private static final class LimitedStream extends ServletInputStream {
        private final ServletInputStream input;
        private int remaining;

        private LimitedStream(ServletInputStream input, int maximum) {
            this.input = input;
            remaining = maximum;
        }

        @Override
        public int read() throws IOException {
            int value = input.read();
            if (value >= 0) {
                count(1);
            }
            return value;
        }

        @Override
        public int read(byte[] bytes, int offset, int length) throws IOException {
            int amount = input.read(bytes, offset, Math.min(length, remaining + 1));
            if (amount > 0) {
                count(amount);
            }
            return amount;
        }

        private void count(int amount) throws PayloadLimitException {
            remaining -= amount;
            if (remaining < 0) {
                throw new PayloadLimitException();
            }
        }

        @Override
        public boolean isFinished() {
            return input.isFinished();
        }

        @Override
        public boolean isReady() {
            return input.isReady();
        }

        @Override
        public void setReadListener(ReadListener listener) {
            input.setReadListener(listener);
        }
    }

    static final class PayloadLimitException extends IOException {
        private static final long serialVersionUID = 1L;
    }
}
