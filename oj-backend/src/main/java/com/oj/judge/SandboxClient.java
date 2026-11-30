package com.oj.judge;

import java.net.URI;
import java.time.Duration;
import java.util.Map;

import com.oj.question.QuestionService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@org.springframework.context.annotation.Profile("!distributed | judge")
@Component
public class SandboxClient {
    public static final String FIXTURE_ECHO =
            "public class Main { public static void main(String[] args) { } } // OJ_FIXTURE_ECHO";
    public static final String FIXTURE_WRONG =
            "public class Main { public static void main(String[] args) { } } // OJ_FIXTURE_WRONG";
    public static final String FIXTURE_COMPILE = "public class Main { // OJ_FIXTURE_COMPILE_ERROR";
    private static final String FIXTURE_DIGEST = "sha256:" + "0".repeat(64);
    private final RestClient client;
    private final String token;
    private final boolean fixtures;
    private final ObjectMapper json;

    public SandboxClient(@Value("${oj.sandbox.url}") String url, @Value("${oj.sandbox.token}") String token,
                         @Value("${oj.sandbox.fixtures}") boolean fixtures, ObjectMapper json) {
        this.token = token;
        this.fixtures = fixtures;
        this.json = json;
        if (url.isBlank()) {
            client = null;
            return;
        }
        URI target = URI.create(url);
        boolean local = "127.0.0.1".equals(target.getHost()) || "localhost".equals(target.getHost());
        if (fixtures || target.getHost() == null || target.getUserInfo() != null || target.getQuery() != null
                || target.getFragment() != null
                || (!"https".equals(target.getScheme()) && !(local && "http".equals(target.getScheme())))
                || token.length() < 32) {
            throw new IllegalArgumentException("Invalid sandbox configuration");
        }
        var requests = new SimpleClientHttpRequestFactory();
        requests.setConnectTimeout(Duration.ofSeconds(2));
        requests.setReadTimeout(Duration.ofSeconds(63));
        client = RestClient.builder().baseUrl(url).requestFactory(requests).build();
    }

    public boolean configured() {
        return fixtures || client != null;
    }

    boolean accepts(String language, String digest) {
        if (fixtures) {
            return "java".equals(language) && FIXTURE_DIGEST.equals(digest);
        }
        return client != null && !FIXTURE_DIGEST.equals(digest);
    }

    Outcome run(JudgeRepository.Job job, QuestionService.ExecutionSpec spec) {
        if (!accepts(job.language(), job.imageDigest())) {
            return new Result(Judgement.system("EXECUTION_CONFIG_ERROR"));
        }
        if (fixtures) {
            return fixture(job.code(), spec);
        }
        try {
            byte[] payload = json.writeValueAsBytes(Map.of("submitId", Long.toString(job.id()),
                    "generation", job.generation(), "code", job.code(), "language", job.language(),
                    "imageDigest", job.imageDigest(),
                    "inputs", spec.cases().stream().map(QuestionService.CaseText::input).toList(),
                    "timeLimitMs", spec.timeLimitMs(), "memoryLimitKiB", spec.memoryLimitKiB(),
                    "executionBudgetMs", 60000));
            return client.post().uri("/inner/sandbox/execute").header("X-Internal-Token", token)
                    .contentType(MediaType.APPLICATION_JSON).contentLength(payload.length).body(payload)
                    .exchange((request, response) -> {
                        int status = response.getStatusCode().value();
                        if (status == 400 || status == 401 || status == 403 || status == 413) {
                            return new Result(Judgement.system("EXECUTION_CONFIG_ERROR"));
                        }
                        byte[] body = response.getBody().readNBytes(8 * 1024 * 1024 + 1);
                        if (body.length > 8 * 1024 * 1024 || (status != 200 && status != 429)) {
                            return new Retry();
                        }
                        var root = json.readTree(body);
                        if (root == null || !integer(root.path("code"))) {
                            return new Retry();
                        }
                        var data = root.path("data");
                        if (status == 429 && root.path("code").asInt() == 42900
                                && "SANDBOX_CAPACITY".equals(data.path("reasonCode").asText())) {
                            String delay = response.getHeaders().getFirst("Retry-After");
                            if (delay != null && delay.matches("[1-9]|[1-5][0-9]|60")) {
                                return new Capacity(Integer.parseInt(delay));
                            }
                        }
                        if (status != 200 || root.path("code").asInt() != 0 || !data.isObject() || data.size() != 4
                                || !data.path("submitId").isTextual()
                                || !Long.toString(job.id()).equals(data.path("submitId").asText())
                                || !integer(data.path("generation"))
                                || job.generation() != data.path("generation").asInt()) {
                            return new Retry();
                        }
                        return switch (data.path("outcome").asText()) {
                            case "COMPLETED" -> completion(data.path("cases"), spec);
                            case "COMPILE_REJECTED" -> compile(data.path("reason").asText(), spec.cases().size());
                            default -> new Retry();
                        };
                    });
        } catch (RestClientException | IllegalArgumentException | tools.jackson.core.JacksonException exception) {
            return new Retry();
        }
    }

    private static boolean integer(JsonNode value) {
        return value.isIntegralNumber() && value.canConvertToInt();
    }

    private Outcome completion(JsonNode cases, QuestionService.ExecutionSpec spec) {
        if (!cases.isArray() || cases.size() != spec.cases().size()) {
            return new Retry();
        }
        for (JsonNode item : cases) {
            var time = item.path("timeMs");
            var memory = item.path("memoryKiB");
            var exit = item.path("exitCode");
            var output = item.path("output");
            if (!item.isObject() || item.size() != 6 || !integer(item.path("index"))
                    || !item.path("terminationReason").isTextual()
                    || (!exit.isNull() && !integer(exit)) || (!output.isNull() && !output.isTextual())
                    || !time.isIntegralNumber() || !time.canConvertToLong()
                    || (!memory.isNull() && (!memory.isIntegralNumber() || !memory.canConvertToLong()))) {
                return new Retry();
            }
        }
        return new Result(JudgingRules.compare(json.treeToValue(cases, CaseResult[].class), spec.cases()));
    }

    private Outcome fixture(String code, QuestionService.ExecutionSpec spec) {
        if (FIXTURE_COMPILE.equals(code)) {
            return compile("SOURCE_ERROR", spec.cases().size());
        }
        if (!FIXTURE_ECHO.equals(code) && !FIXTURE_WRONG.equals(code)) {
            return new Result(Judgement.system("EXECUTION_CONFIG_ERROR"));
        }
        CaseResult[] output = new CaseResult[spec.cases().size()];
        for (int index = 0; index < output.length; index++) {
            String value = FIXTURE_ECHO.equals(code) ? spec.cases().get(index).input() : "OJ_FIXTURE_WRONG";
            output[index] = new CaseResult(index, "EXITED", 0, value, 1L, null);
        }
        return new Result(JudgingRules.compare(output, spec.cases()));
    }

    private Outcome compile(String reason, int total) {
        return switch (reason) {
            case "SOURCE_ERROR" -> new Result(Judgement.result(Verdict.COMPILE_ERROR, 0, total, null, null));
            case "RESOURCE_LIMIT" -> new Result(
                    Judgement.result(Verdict.COMPILE_LIMIT_EXCEEDED, 0, total, null, null));
            default -> new Retry();
        };
    }

    sealed interface Outcome permits Result, Retry, Capacity {
    }

    record Result(Judgement judgement) implements Outcome {
    }

    record Retry() implements Outcome {
    }

    record Capacity(int delaySeconds) implements Outcome {
    }

    record CaseResult(Integer index, String terminationReason, Integer exitCode, String output,
                      Long timeMs, Long memoryKiB) {
    }
}
