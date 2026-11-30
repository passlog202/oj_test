package com.oj.question;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.oj.common.Api;
import com.oj.common.Digests;
import com.oj.common.ServiceDirectory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
@Profile("distributed & judge")
public class QuestionClient implements QuestionPort {
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(100))
            .version(HttpClient.Version.HTTP_1_1).build();
    private final ObjectMapper json;
    private final ServiceDirectory routes;
    private final String token;

    public QuestionClient(ObjectMapper json, ServiceDirectory routes,
                          @Value("${OJ_INTERNAL_TOKEN}") String token) {
        this.json = json;
        this.routes = routes;
        this.token = token;
    }

    @Override
    public long publishedRevision(long questionId) {
        JsonNode data = invoke("/inner/question/" + questionId + "/published-revision", null, 120);
        if (!Long.toString(questionId).equals(data.path("questionId").asText())) {
            throw unavailable();
        }
        return Api.id(data.path("revisionId").asText());
    }

    @Override
    public QuestionService.ContestStatement contestStatement(long questionId) {
        var data = invoke("/inner/question/" + questionId + "/contest-statement", null, 500);
        try {
            var statement = json.treeToValue(data, QuestionService.ContestStatement.class);
            if (Api.id(statement.questionId()) != questionId || Api.id(statement.revisionId()) < 1
                    || statement.title() == null || statement.content() == null
                    || statement.timeLimitMs() < 1 || statement.memoryLimitKiB() < 1) {
                throw unavailable();
            }
            return statement;
        } catch (JacksonException | ResponseStatusException exception) {
            throw unavailable();
        }
    }

    @Override
    public QuestionService.ExecutionSpec executionSpec(long questionId, long revisionId) {
        String path = "/inner/question/" + questionId + "/revisions/" + revisionId;
        JsonNode spec = invoke(path, null, 2000);
        JsonNode result = invoke(path + "/cases", null, 3000);
        JsonNode manifest = spec.path("cases");
        if (!spec.path("questionId").asText().equals(Long.toString(questionId))
                || !spec.path("revisionId").asText().equals(Long.toString(revisionId))
                || !result.path("questionId").asText().equals(Long.toString(questionId))
                || !result.path("revisionId").asText().equals(Long.toString(revisionId))
                || !"STANDARD_V1".equals(spec.path("comparisonRule").asText())
                || !manifest.isArray() || !result.path("cases").isArray()
                || manifest.size() != result.path("cases").size() || manifest.size() < 1 || manifest.size() > 16) {
            throw unavailable();
        }
        List<QuestionService.CaseText> cases = result.path("cases").valueStream()
                .map(node -> json.treeToValue(node, QuestionService.CaseText.class)).toList();
        for (int index = 0; index < cases.size(); index++) {
            verifyCase(index, cases.get(index), manifest.get(index));
        }
        return new QuestionService.ExecutionSpec(spec.path("timeLimitMs").asInt(),
                spec.path("memoryLimitKiB").asInt(), cases);
    }

    private static void verifyCase(int index, QuestionService.CaseText value, JsonNode reference) {
        if (reference.path("index").asInt(-1) != index || value.input() == null || value.expectedOutput() == null
                || !matchesDigest(value.input(), reference.path("inputDigest").asText())
                || !matchesDigest(value.expectedOutput(), reference.path("expectedOutputDigest").asText())) {
            throw unavailable();
        }
    }

    private static boolean matchesDigest(String value, String digest) {
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        return bytes.length <= 65536 && Digests.fingerprint(bytes).equals(digest);
    }

    @Override
    public void applyStatistics(long submitId, long eventId, long questionId, boolean accepted) {
        var body = Map.of("submitId", Long.toString(submitId), "eventId", Long.toString(eventId),
                "questionId", Long.toString(questionId), "accepted", accepted);
        invoke("/inner/question/stat-applied", body, 3000);
    }

    @Override
    public List<String> appliedIds(List<Long> ids) {
        List<String> requested = ids.stream().map(String::valueOf).toList();
        JsonNode data = invoke("/inner/question/stat-applied/lookup",
                Map.of("submitIds", requested), 3000);
        JsonNode applied = data.path("appliedSubmitIds");
        if (!applied.isArray() || applied.size() > requested.size()) {
            throw unavailable();
        }
        Set<String> remaining = new HashSet<>(requested);
        List<String> confirmed = new ArrayList<>(applied.size());
        for (JsonNode id : applied) {
            if (!id.isString() || !remaining.remove(id.asText())) {
                throw unavailable();
            }
            confirmed.add(id.asText());
        }
        return List.copyOf(confirmed);
    }

    private JsonNode invoke(String path, Object body, long timeoutMs) {
        var request = HttpRequest.newBuilder(URI.create(routes.get("question") + path))
                .timeout(Duration.ofMillis(timeoutMs))
                .header("X-Internal-Token", token);
        if (body != null) {
            request.header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body)));
        }
        try {
            var response = http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() == 404) {
                throw Api.notFound();
            }
            if (response.statusCode() != 200) {
                throw unavailable();
            }
            JsonNode envelope = json.readTree(response.body());
            if (envelope == null || !envelope.path("code").isIntegralNumber()
                    || !"0".equals(envelope.path("code").asText()) || !envelope.path("message").isString()
                    || !envelope.has("data")) {
                throw unavailable();
            }
            return envelope.path("data");
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | JacksonException exception) {
            throw unavailable();
        }
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
    }
}
