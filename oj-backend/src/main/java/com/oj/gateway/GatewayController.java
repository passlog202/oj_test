package com.oj.gateway;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;

import com.oj.common.Api;
import com.oj.common.GatewayHeaders;
import com.oj.common.ServiceDirectory;
import com.oj.user.RedisSessions;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("distributed & gateway")
public class GatewayController {
    private static final List<String> RESPONSE_HEADERS = List.of("Content-Type", "Cache-Control", "Location",
            "Retry-After", "WWW-Authenticate");
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(1)).build();
    private final ServiceDirectory routes;
    private final String token;
    private final RedisSessions sessions;

    public GatewayController(RedisSessions sessions, ServiceDirectory routes, Environment env) {
        this.sessions = sessions;
        this.routes = routes;
        token = env.getRequiredProperty("OJ_GATEWAY_TOKEN");
        if (token.length() < 32) {
            throw new IllegalArgumentException("OJ_GATEWAY_TOKEN must be at least 32 characters");
        }
    }

    @RequestMapping(path = "/api/{service}/**",
            method = {RequestMethod.GET, RequestMethod.POST, RequestMethod.PUT})
    ResponseEntity<byte[]> forward(HttpServletRequest incoming, @RequestBody(required = false) byte[] body) {
        return send(upstreamRequest(incoming, body));
    }

    @GetMapping("/api/judge/progress/{id}")
    CompletableFuture<ResponseEntity<byte[]>> forwardProgress(HttpServletRequest incoming) {
        return client.sendAsync(upstreamRequest(incoming, null), HttpResponse.BodyHandlers.ofByteArray())
                .handle((response, failure) -> {
                    if (failure != null) {
                        throw unavailable();
                    }
                    return relay(response);
                });
    }

    private HttpRequest upstreamRequest(HttpServletRequest incoming, byte[] body) {
        String path = incoming.getRequestURI();
        if (!path.matches("/api/(user|question|judge|contest)(/[A-Za-z0-9_-]+)*")) {
            throw Api.notFound();
        }
        String service = path.split("/", 4)[2];
        String query = incoming.getQueryString();
        if ("contest".equals(service)) {
            service = "judge";
        }
        String authorization = incoming.getHeader(HttpHeaders.AUTHORIZATION);
        URI target = URI.create(routes.get(service) + path + (query == null ? "" : "?" + query));
        var request = HttpRequest.newBuilder(target)
                .timeout(Duration.ofSeconds(8)).header(GatewayHeaders.TOKEN, token)
                .method(incoming.getMethod(), body == null ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofByteArray(body));
        for (String header : List.of("Content-Type", "Idempotency-Key")) {
            String value = incoming.getHeader(header);
            if (value != null) {
                request.header(header, value);
            }
        }
        boolean anonymous = "POST".equals(incoming.getMethod())
                && ("/api/user/register".equals(path) || "/api/user/login".equals(path));
        if (!anonymous) {
            var identity = sessions.authenticate(authorization);
            request.header(GatewayHeaders.USER, Long.toString(identity.id())).header(GatewayHeaders.ROLE,
                    identity.role());
            if ("/api/user/logout".equals(path)) {
                request.header(HttpHeaders.AUTHORIZATION, authorization);
            }
        }
        return request.build();
    }

    @RequestMapping("/inner/**")
    void denyInternalPath() {
        throw Api.notFound();
    }

    private ResponseEntity<byte[]> send(HttpRequest request) {
        try {
            return relay(client.send(request, HttpResponse.BodyHandlers.ofByteArray()));
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException exception) {
            throw unavailable();
        }
    }

    private static ResponseEntity<byte[]> relay(HttpResponse<byte[]> upstream) {
        var response = ResponseEntity.status(upstream.statusCode());
        for (String header : RESPONSE_HEADERS) {
            upstream.headers().allValues(header).forEach(value -> response.header(header, value));
        }
        return response.body(upstream.body());
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
    }
}
