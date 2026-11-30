package com.oj.question;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;

import com.oj.common.Digests;
import com.oj.common.HttpErrors;
import com.oj.common.InternalAccess;
import com.oj.common.ServiceDirectory;
import com.oj.user.RedisSessions;
import com.oj.user.Sessions;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

class QuestionControllerTest {
    private static final String CURRENT_INTERNAL = "i".repeat(32);
    private static final String PREVIOUS_INTERNAL = "p".repeat(32);
    private final QuestionService questions = mock(QuestionService.class);
    private final Sessions sessions = mock(Sessions.class);
    private final InternalAccess internal = new InternalAccess(CURRENT_INTERNAL, PREVIOUS_INTERNAL);
    private final ObjectMapper json = new ObjectMapper();
    private MockMvc mvc;
    private HttpServer server;

    @BeforeEach
    void setUp() throws IOException {
        mvc = MockMvcBuilders.standaloneSetup(new QuestionController(questions, sessions, internal))
                .setControllerAdvice(new HttpErrors())
                .build();
        when(sessions.require("Bearer user")).thenReturn(new RedisSessions.Identity(10L, "user"));
        when(sessions.requireAdmin("Bearer admin")).thenReturn(new RedisSessions.Identity(1L, "admin"));
        when(sessions.requireAdmin("Bearer user")).thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN));
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.start();
    }

    @AfterEach
    void tearDown() {
        server.stop(0);
    }

    @Test
    void coversPublicAndAdminEndpointsWithAuthAndValidation() throws Exception {
        when(questions.list("Sum", "array", 1, 1, 20)).thenReturn(new QuestionService.Page(
                List.of(new QuestionService.PublicQuestion("101", "Two Sum", null, List.of("array"), 1, 5, 3,
                        null, null)),
                1L, 1, 20));
        mvc.perform(get("/api/question/list")
                        .header("Authorization", "Bearer user")
                        .param("title", "Sum")
                        .param("tag", "array")
                        .param("difficulty", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));

        when(questions.publicDetail(101L)).thenReturn(new QuestionService.PublicQuestion(
                "101", "Two Sum", "Desc", List.of("array"), 1, 5, 3, 1000, 65536));
        mvc.perform(get("/api/question/101").header("Authorization", "Bearer user"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Two Sum"));

        var meta = new QuestionService.Metadata("101", 1, 0L, "DRAFT", null);
        when(questions.create(eq(1L), any())).thenReturn(meta);
        mvc.perform(post("/api/question")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Two Sum\",\"content\":\"Desc\",\"tags\":[\"array\"],\"difficulty\":1}"))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "/api/question/admin/101/draft"))
                .andExpect(jsonPath("$.data.questionId").value("101"));

        mvc.perform(post("/api/question")
                        .header("Authorization", "Bearer user")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Two Sum\",\"content\":\"Desc\",\"tags\":[],\"difficulty\":0}"))
                .andExpect(status().isForbidden());

        var viewNoCases = new QuestionService.DraftView(meta, "Two Sum", "Desc", List.of("array"), 1, 0,
                null, null, null);
        when(questions.inspect(101L, false)).thenReturn(viewNoCases);
        mvc.perform(get("/api/question/admin/101/draft").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.data.cases").doesNotExist());

        var viewWithCases = new QuestionService.DraftView(meta, "Two Sum", "Desc", List.of("array"), 1, 1,
                1000, 65536, List.of(new QuestionService.CaseText("1\n", "1\n")));
        when(questions.inspect(101L, true)).thenReturn(viewWithCases);
        mvc.perform(get("/api/question/admin/101/draft")
                        .header("Authorization", "Bearer admin")
                        .param("includeCases", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cases[0].input").value("1\n"));

        when(questions.listDrafts(1, 20)).thenReturn(new QuestionService.DraftPage(
                List.of(new QuestionService.DraftListItem("101", "Two Sum", 1, 0L, "DRAFT", null)), 1L, 1, 20));
        mvc.perform(get("/api/question/admin/list").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));

        when(questions.update(eq(101L), eq(1), any())).thenReturn(2);
        mvc.perform(put("/api/question/101/draft")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedDraftVersion\":1,\"title\":\"T\",\"content\":\"C\","
                                + "\"tags\":[],\"difficulty\":0}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.draftVersion").value(2));

        when(questions.replaceCases(eq(101L), any())).thenReturn(new QuestionService.CasesUpdated(3, 1));
        mvc.perform(put("/api/question/101/draft/cases")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedDraftVersion\":2,\"timeLimitMs\":1000,\"memoryLimitKiB\":65536,"
                                + "\"cases\":[{\"input\":\"1\",\"expectedOutput\":\"1\"}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.draftVersion").value(3));

        var pubMeta = new QuestionService.Metadata("101", 3, 1L, "PUBLISHED", "201");
        when(questions.publish(eq(101L), eq(1L), any())).thenReturn(pubMeta);
        mvc.perform(post("/api/question/101/publish")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedDraftVersion\":3,\"expectedPublicationVersion\":0}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.publicationStatus").value("PUBLISHED"));

        mvc.perform(post("/api/question/101/offline")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest());

        when(questions.offline(101L, 1L)).thenReturn(
                new QuestionService.Metadata("101", 3, 2L, "OFFLINE", "201"));
        mvc.perform(post("/api/question/101/offline")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedPublicationVersion\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.publicationStatus").value("OFFLINE"));
    }

    @Test
    void coversInternalEndpointsAndQuestionClientContractVerification() throws Exception {
        mvc.perform(get("/inner/question/101/published-revision"))
                .andExpect(status().isUnauthorized());

        when(questions.publishedRevision(101L)).thenReturn(201L);
        mvc.perform(get("/inner/question/101/published-revision").header("X-Internal-Token", PREVIOUS_INTERNAL))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionId").value("201"));

        var statement = new QuestionService.ContestStatement("101", "201", "Two Sum", "Body", 1000, 65536);
        when(questions.contestStatement(101L)).thenReturn(statement);
        mvc.perform(get("/inner/question/101/contest-statement").header("X-Internal-Token", CURRENT_INTERNAL))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Two Sum"));

        String inDigest = Digests.fingerprint("1\n".getBytes(StandardCharsets.UTF_8));
        String outDigest = Digests.fingerprint("2\n".getBytes(StandardCharsets.UTF_8));
        when(questions.revisionSpec(101L, 201L)).thenReturn(new QuestionService.RevisionSpec(
                "101", "201", "STANDARD_V1", 1000, 65536,
                List.of(new QuestionService.CaseRef(0, inDigest, outDigest))));
        when(questions.executionSpec(101L, 201L)).thenReturn(new QuestionService.ExecutionSpec(
                1000, 65536, List.of(new QuestionService.CaseText("1\n", "2\n"))));

        mvc.perform(get("/inner/question/101/revisions/201").header("X-Internal-Token", CURRENT_INTERNAL))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.comparisonRule").value("STANDARD_V1"));
        mvc.perform(get("/inner/question/101/revisions/201/cases").header("X-Internal-Token", CURRENT_INTERNAL))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cases[0].expectedOutput").value("2\n"));

        mvc.perform(post("/inner/question/stat-applied/lookup")
                        .header("X-Internal-Token", CURRENT_INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest());

        when(questions.appliedIds(List.of(901L))).thenReturn(List.of("901"));
        mvc.perform(post("/inner/question/stat-applied/lookup")
                        .header("X-Internal-Token", CURRENT_INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"submitIds\":[\"901\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.appliedSubmitIds[0]").value("901"));

        mvc.perform(post("/inner/question/stat-applied")
                        .header("X-Internal-Token", CURRENT_INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"submitId\":\"901\",\"eventId\":\"801\",\"questionId\":\"101\"}"))
                .andExpect(status().isBadRequest());

        mvc.perform(post("/inner/question/stat-applied")
                        .header("X-Internal-Token", CURRENT_INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"submitId\":\"901\",\"eventId\":\"801\","
                                + "\"questionId\":\"101\",\"accepted\":true}"))
                .andExpect(status().isOk());
        verify(questions).applyStatistics(901L, 801L, 101L, true);

        exerciseQuestionClient(inDigest, outDigest);
    }

    private void exerciseQuestionClient(String inDigest, String outDigest) {
        server.createContext("/inner/question/101/published-revision", exchange -> reply(exchange, 200,
                "{\"code\":0,\"message\":\"ok\",\"data\":{\"questionId\":\"101\",\"revisionId\":\"201\"}}"));
        server.createContext("/inner/question/404/published-revision", exchange -> reply(exchange, 404,
                "{\"code\":404,\"message\":\"not found\",\"data\":null}"));
        server.createContext("/inner/question/101/contest-statement", exchange -> reply(exchange, 200,
                "{\"code\":0,\"message\":\"ok\",\"data\":{\"questionId\":\"101\",\"revisionId\":\"201\","
                        + "\"title\":\"Two Sum\",\"content\":\"Body\",\"timeLimitMs\":1000,"
                        + "\"memoryLimitKiB\":65536}}"));
        server.createContext("/inner/question/101/revisions/201", exchange -> reply(exchange, 200,
                "{\"code\":0,\"message\":\"ok\",\"data\":{\"questionId\":\"101\",\"revisionId\":\"201\","
                        + "\"comparisonRule\":\"STANDARD_V1\",\"timeLimitMs\":1000,\"memoryLimitKiB\":65536,"
                        + "\"cases\":[{\"index\":0,\"inputDigest\":\"" + inDigest
                        + "\",\"expectedOutputDigest\":\"" + outDigest + "\"}]}}"));
        server.createContext("/inner/question/101/revisions/201/cases", exchange -> reply(exchange, 200,
                "{\"code\":0,\"message\":\"ok\",\"data\":{\"questionId\":\"101\",\"revisionId\":\"201\","
                        + "\"cases\":[{\"input\":\"1\\n\",\"expectedOutput\":\"2\\n\"}]}}"));
        server.createContext("/inner/question/101/revisions/202", exchange -> reply(exchange, 200,
                "{\"code\":0,\"message\":\"ok\",\"data\":{\"questionId\":\"101\",\"revisionId\":\"202\","
                        + "\"comparisonRule\":\"STANDARD_V1\",\"timeLimitMs\":1000,\"memoryLimitKiB\":65536,"
                        + "\"cases\":[{\"index\":0,\"inputDigest\":\"bad\",\"expectedOutputDigest\":\"bad\"}]}}"));
        server.createContext("/inner/question/101/revisions/202/cases", exchange -> reply(exchange, 200,
                "{\"code\":0,\"message\":\"ok\",\"data\":{\"questionId\":\"101\",\"revisionId\":\"202\","
                        + "\"cases\":[{\"input\":\"1\\n\",\"expectedOutput\":\"2\\n\"}]}}"));
        server.createContext("/inner/question/stat-applied", exchange -> reply(exchange, 200,
                "{\"code\":0,\"message\":\"ok\",\"data\":null}"));

        ServiceDirectory routes = mock(ServiceDirectory.class);
        when(routes.get("question")).thenReturn("http://127.0.0.1:" + server.getAddress().getPort());
        var client = new QuestionClient(json, routes, CURRENT_INTERNAL);

        assertEquals(201L, client.publishedRevision(101L));
        var missing = assertThrows(ResponseStatusException.class, () -> client.publishedRevision(404L));
        assertEquals(HttpStatus.NOT_FOUND, missing.getStatusCode());
        assertEquals("Two Sum", client.contestStatement(101L).title());
        assertEquals(1, client.executionSpec(101L, 201L).cases().size());
        var corrupted = assertThrows(ResponseStatusException.class, () -> client.executionSpec(101L, 202L));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, corrupted.getStatusCode());
        client.applyStatistics(901L, 801L, 101L, true);
    }

    private static void reply(com.sun.net.httpserver.HttpExchange exchange, int code, String body) throws IOException {
        try (exchange) {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(code, bytes.length);
            exchange.getResponseBody().write(bytes);
        }
    }
}
