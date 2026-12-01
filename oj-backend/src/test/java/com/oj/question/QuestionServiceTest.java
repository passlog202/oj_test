package com.oj.question;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.lang.reflect.Proxy;
import java.lang.reflect.RecordComponent;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;

import com.oj.common.Db;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

class QuestionServiceTest {
    @TempDir
    Path tempDir;

    private final ObjectMapper json = new ObjectMapper();
    private FakeQuestionSql sql;
    private CaseStore caseStore;
    private QuestionService service;

    @BeforeEach
    void setUp() {
        sql = new FakeQuestionSql();
        caseStore = new CaseStore(tempDir.toString());
        Db db = mock(Db.class);
        PlatformTransactionManager txManager = new NoOpTransactionManager();
        when(db.sql()).thenAnswer(invocation -> sql);
        when(db.transactions()).thenReturn(new TransactionTemplate(txManager));
        service = new QuestionService(db, json, caseStore);
    }

    @Test
    void fullLifecycleFromDraftToPublishPublicListAndOffline() {
        var created = service.create(100L, new QuestionService.Fields(
                "Two Sum", "Return indices", List.of("array", "hash"), 0));
        long id = Long.parseLong(created.questionId());
        assertEquals(1, created.draftVersion());
        assertEquals(0L, created.publicationVersion());
        assertEquals("DRAFT", created.publicationStatus());
        assertNull(created.publishedRevisionId());

        var emptyInspect = service.inspect(id, true);
        assertEquals(0, emptyInspect.caseCount());
        assertEquals(List.of(), emptyInspect.cases());
        assertNull(service.inspect(id, false).cases());

        int v2 = service.update(id, 1, new QuestionService.Fields(
                "Two Sum Updated", "Return 0-based indices", List.of("array"), 1));
        assertEquals(2, v2);
        assertConflict("VERSION_CONFLICT", () -> service.update(id, 1, new QuestionService.Fields(
                "Stale", "Body", List.of(), 0)));
        assertConflict("DRAFT_NOT_PUBLISHABLE",
                () -> service.publish(id, 100L, new QuestionService.PublishRequest(2, 0L)));
        assertConflict("NEVER_PUBLISHED", () -> service.offline(id, 0L));

        var casesUpdated = service.replaceCases(id, new QuestionService.CasesRequest(
                2, 1000, 65536, List.of(new QuestionService.CaseText("2 7\n", "9\n"))));
        assertEquals(3, casesUpdated.draftVersion());
        assertEquals(1, casesUpdated.caseCount());

        var fullInspect = service.inspect(id, true);
        assertEquals(1, fullInspect.caseCount());
        assertEquals(1000, fullInspect.timeLimitMs());
        assertEquals(65536, fullInspect.memoryLimitKiB());
        assertEquals("9\n", fullInspect.cases().getFirst().expectedOutput());

        var published = service.publish(id, 100L, new QuestionService.PublishRequest(3, 0L));
        assertEquals("PUBLISHED", published.publicationStatus());
        assertEquals(1L, published.publicationVersion());
        long revId = Long.parseLong(published.publishedRevisionId());

        var replayPublish = service.publish(id, 100L, new QuestionService.PublishRequest(3, 0L));
        assertEquals(published.publishedRevisionId(), replayPublish.publishedRevisionId());

        assertEquals(revId, service.publishedRevision(id));
        var publicDetail = service.publicDetail(id);
        assertEquals("Two Sum Updated", publicDetail.title());
        assertEquals(1000, publicDetail.timeLimitMs());
        var publicCached = service.publicDetail(id);
        assertEquals(publicDetail, publicCached);

        var statement = service.contestStatement(id);
        assertEquals(Long.toString(revId), statement.revisionId());
        assertEquals("Two Sum Updated", statement.title());

        var execSpec = service.executionSpec(id, revId);
        assertEquals(1, execSpec.cases().size());
        var revSpec = service.revisionSpec(id, revId);
        assertEquals("STANDARD_V1", revSpec.comparisonRule());
        assertEquals(1, revSpec.cases().size());

        sql.clearSummaryCacheTrigger = false;
        var unfiltered = service.list(null, null, null, 1, 20);
        assertEquals(1L, unfiltered.total());
        assertEquals("Two Sum Updated", unfiltered.records().getFirst().title());

        var filtered = service.list("Two", "array", 1, 1, 20);
        assertEquals(1L, filtered.total());
        assertEquals(1, filtered.records().size());

        var emptyFiltered = service.list("Nonexistent", "", 2, 1, 20);
        assertEquals(0L, emptyFiltered.total());

        var offlined = service.offline(id, 1L);
        assertEquals("OFFLINE", offlined.publicationStatus());
        assertEquals(2L, offlined.publicationVersion());
        assertEquals("OFFLINE", service.offline(id, 1L).publicationStatus());

        var drafts = service.listDrafts(1, 20);
        assertEquals(1L, drafts.total());
        assertEquals("OFFLINE", drafts.records().getFirst().publicationStatus());

        var republishSameDraft = service.publish(id, 100L, new QuestionService.PublishRequest(3, 2L));
        assertEquals("PUBLISHED", republishSameDraft.publicationStatus());
        assertEquals(Long.toString(revId), republishSameDraft.publishedRevisionId());
    }

    @Test
    void validatesFieldsCasesVersionsAndPaginationBoundaries() {
        assertBadRequest(() -> service.create(1L, new QuestionService.Fields("", "ok", List.of(), 0)));
        assertBadRequest(() -> service.create(1L, new QuestionService.Fields("ok", "   ", List.of(), 0)));
        assertBadRequest(() -> service.create(1L, new QuestionService.Fields("ok", "ok", null, 0)));
        assertBadRequest(() -> service.create(1L, new QuestionService.Fields("ok", "ok", List.of("a", "a"), 0)));
        assertBadRequest(() -> service.create(1L, new QuestionService.Fields("ok", "ok", List.of(""), 0)));
        assertBadRequest(() -> service.create(1L, new QuestionService.Fields("ok", "ok", List.of(), 3)));
        assertBadRequest(() -> service.create(1L, new QuestionService.Fields("ok", "ok", List.of(), -1)));

        var created = service.create(1L, new QuestionService.Fields("Valid", "Content", List.of("dp"), 2));
        long id = Long.parseLong(created.questionId());

        assertBadRequest(() -> service.update(id, 0, new QuestionService.Fields("Valid", "Content", List.of(), 0)));
        assertBadRequest(() -> service.replaceCases(id, new QuestionService.CasesRequest(1, 0, 65536,
                List.of(new QuestionService.CaseText("1", "1")))));
        assertBadRequest(() -> service.replaceCases(id, new QuestionService.CasesRequest(1, 1000, 32768,
                List.of(new QuestionService.CaseText("1", "1")))));
        assertBadRequest(() -> service.replaceCases(id, new QuestionService.CasesRequest(1, 1000, 65536, List.of())));
        assertBadRequest(() -> service.replaceCases(id, new QuestionService.CasesRequest(
                1, 3000, 65536, java.util.Collections.nCopies(15, new QuestionService.CaseText("1", "1")))));

        List<QuestionService.CaseText> withNull = new ArrayList<>();
        withNull.add(null);
        assertBadRequest(() -> service.replaceCases(id, new QuestionService.CasesRequest(1, 500, 65536, withNull)));

        assertBadRequest(() -> service.publish(id, 1L, new QuestionService.PublishRequest(1, null)));
        assertBadRequest(() -> service.publish(id, 1L, new QuestionService.PublishRequest(1, -1L)));
        assertBadRequest(() -> service.offline(id, 4294967296L));
        assertConflict("VERSION_CONFLICT",
                () -> service.publish(id, 1L, new QuestionService.PublishRequest(1, 4294967295L)));

        assertBadRequest(() -> service.list(null, null, null, 0, 20));
        assertBadRequest(() -> service.list(null, null, null, 1, 101));
        assertBadRequest(() -> service.list(null, null, 5, 1, 20));
        assertBadRequest(() -> service.listDrafts(0, 20));
        assertBadRequest(() -> service.listDrafts(1, 0));

        assertNotFound(() -> service.publicDetail(9999L));
        assertNotFound(() -> service.publishedRevision(9999L));
        assertNotFound(() -> service.executionSpec(id, 9999L));
    }

    @Test
    void appliesStatisticsIdempotentlyAndHandlesDuplicateKeyRace() {
        var created = service.create(1L, new QuestionService.Fields("Stats", "Body", List.of(), 0));
        long id = Long.parseLong(created.questionId());

        assertEquals(List.of(), service.appliedIds(List.of()));

        service.applyStatistics(501L, 701L, id, true);
        service.applyStatistics(501L, 701L, id, true);
        assertEquals(List.of("501"), service.appliedIds(List.of(501L, 502L)));
        assertEquals(1L, sql.questions.get(id).submitNum);
        assertEquals(1L, sql.questions.get(id).acceptedNum);

        assertThrows(IllegalStateException.class, () -> service.applyStatistics(501L, 701L, id, false));

        sql.simulateDuplicateOnStatInsert.set(true);
        sql.stats.put(502L, new StatRow(702L, id, false));
        service.applyStatistics(502L, 702L, id, false);
        assertEquals(List.of("501", "502"), service.appliedIds(List.of(501L, 502L)));
    }

    @Test
    void uncachedFirstPageUsesCountQueryWhenPageIsFull() {
        long q1 = Long.parseLong(service.create(1L, new QuestionService.Fields("Q1", "B1", List.of("t"), 0))
                .questionId());
        service.replaceCases(q1, new QuestionService.CasesRequest(1, 500, 65536,
                List.of(new QuestionService.CaseText("1", "1"))));
        service.publish(q1, 1L, new QuestionService.PublishRequest(2, 0L));

        long q2 = Long.parseLong(service.create(1L, new QuestionService.Fields("Q2", "B2", List.of("t"), 0))
                .questionId());
        service.replaceCases(q2, new QuestionService.CasesRequest(1, 500, 65536,
                List.of(new QuestionService.CaseText("2", "2"))));
        service.publish(q2, 1L, new QuestionService.PublishRequest(2, 0L));

        var freshDb = mock(Db.class);
        when(freshDb.sql()).thenReturn(sql);
        when(freshDb.transactions()).thenReturn(new TransactionTemplate(new NoOpTransactionManager()));
        var uncachedService = new QuestionService(freshDb, json, caseStore);

        var page1 = uncachedService.list(null, null, null, 1, 1);
        assertEquals(2L, page1.total());
        assertEquals(1, page1.records().size());

        var filteredPage1 = uncachedService.list("Q", "t", 0, 1, 1);
        assertEquals(2L, filteredPage1.total());
        assertEquals(1, filteredPage1.records().size());
    }

    @Test
    void cachedListJsonCachesHotPageAndEvictsOnPublicationChange() {
        long q1 = Long.parseLong(service.create(1L, new QuestionService.Fields("Cached Q", "Body", List.of("dp"), 0))
                .questionId());
        service.replaceCases(q1, new QuestionService.CasesRequest(1, 500, 65536,
                List.of(new QuestionService.CaseText("1", "1"))));
        service.publish(q1, 1L, new QuestionService.PublishRequest(2, 0L));

        byte[] first = service.cachedListJson(null, null, null, 1, 20);
        byte[] second = service.cachedListJson(null, null, null, 1, 20);
        assertSame(first, second);
        assertTrue(new String(first, StandardCharsets.UTF_8).contains("\"total\":1"));
        assertNull(service.cachedListJson("Cached", null, null, 1, 20));

        service.offline(q1, 1L);
        byte[] afterOffline = service.cachedListJson(null, null, null, 1, 20);
        assertTrue(new String(afterOffline, StandardCharsets.UTF_8).contains("\"total\":0"));
    }

    private static void assertBadRequest(Runnable action) {
        var error = assertThrows(ResponseStatusException.class, action::run);
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
    }

    private static void assertConflict(String reason, Runnable action) {
        var error = assertThrows(ResponseStatusException.class, action::run);
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        assertEquals(reason, error.getReason());
    }

    private static void assertNotFound(Runnable action) {
        var error = assertThrows(ResponseStatusException.class, action::run);
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
    }

    private static final class NoOpTransactionManager implements PlatformTransactionManager {
        @Override
        public TransactionStatus getTransaction(TransactionDefinition definition) {
            return new SimpleTransactionStatus();
        }

        @Override
        public void commit(TransactionStatus status) {
        }

        @Override
        public void rollback(TransactionStatus status) {
        }
    }

    private static final class QuestionRow {
        long id;
        String title;
        String content;
        String tags;
        int difficulty;
        int draftVersion = 1;
        long publicationVersion;
        int publicationStatus;
        Long publishedRevisionId;
        long submitNum;
        long acceptedNum;
    }

    private record CaseSetRow(String caseManifest, int timeLimitMs, int memoryLimitKib) {
    }

    private record RevisionRow(long id, long questionId, int sourceDraftVersion, String title, String content,
                               String tags, int difficulty, String caseManifest, int timeLimitMs, int memoryLimitKib) {
    }

    private record StatRow(long eventId, long questionId, boolean accepted) {
    }

    private static final class FakeQuestionSql implements JdbcClient {
        final Map<Long, QuestionRow> questions = new LinkedHashMap<>();
        final Map<Long, CaseSetRow> caseSets = new LinkedHashMap<>();
        final Map<Long, RevisionRow> revisions = new LinkedHashMap<>();
        final Map<Long, StatRow> stats = new LinkedHashMap<>();
        final AtomicLong questionSeq = new AtomicLong(1000);
        final AtomicLong revisionSeq = new AtomicLong(2000);
        final AtomicBoolean simulateDuplicateOnStatInsert = new AtomicBoolean();
        boolean clearSummaryCacheTrigger;

        @Override
        public StatementSpec sql(String sqlText) {
            return new Spec(sqlText.strip());
        }

        private final class Spec implements StatementSpec {
            private final String query;
            private final Map<String, Object> params = new LinkedHashMap<>();

            private Spec(String query) {
                this.query = query;
            }

            @Override
            public StatementSpec withFetchSize(int fetchSize) {
                return this;
            }

            @Override
            public StatementSpec withMaxRows(int maxRows) {
                return this;
            }

            @Override
            public StatementSpec withQueryTimeout(int timeout) {
                return this;
            }

            @Override
            public StatementSpec param(Object value) {
                return this;
            }

            @Override
            public StatementSpec param(int jdbcIndex, Object value) {
                return this;
            }

            @Override
            public StatementSpec param(int jdbcIndex, Object value, int sqlType) {
                return this;
            }

            @Override
            public StatementSpec param(String name, Object value) {
                params.put(name, value);
                return this;
            }

            @Override
            public StatementSpec param(String name, Object value, int sqlType) {
                params.put(name, value);
                return this;
            }

            @Override
            public StatementSpec params(Object... values) {
                return this;
            }

            @Override
            public StatementSpec params(List<?> values) {
                return this;
            }

            @Override
            public StatementSpec params(Map<String, ?> paramMap) {
                params.putAll(paramMap);
                return this;
            }

            @Override
            public StatementSpec paramSource(Object namedParamObject) {
                return this;
            }

            @Override
            public StatementSpec paramSource(org.springframework.jdbc.core.namedparam.SqlParameterSource source) {
                return this;
            }

            @Override
            public ResultQuerySpec query() {
                throw new UnsupportedOperationException();
            }

            @Override
            public <T> MappedQuerySpec<T> query(Class<T> mappedClass) {
                List<Map<String, Object>> rows = executeSelect();
                List<T> mapped = rows.stream().map(row -> convertRow(row, mappedClass)).toList();
                return new Mapped<>(mapped);
            }

            @Override
            public <T> MappedQuerySpec<T> query(RowMapper<T> rowMapper) {
                List<Map<String, Object>> rows = executeSelect();
                List<T> mapped = new ArrayList<>(rows.size());
                try {
                    for (int index = 0; index < rows.size(); index++) {
                        mapped.add(rowMapper.mapRow(resultSet(rows.get(index)), index));
                    }
                } catch (java.sql.SQLException exception) {
                    throw new IllegalStateException(exception);
                }
                return new Mapped<>(mapped);
            }

            @Override
            public void query(RowCallbackHandler handler) {
                throw new UnsupportedOperationException();
            }

            @Override
            public <T> T query(ResultSetExtractor<T> extractor) {
                throw new UnsupportedOperationException();
            }

            @Override
            public int update() {
                return executeUpdate(null);
            }

            @Override
            public int update(KeyHolder generatedKeyHolder) {
                return executeUpdate(generatedKeyHolder);
            }

            @Override
            public int update(KeyHolder generatedKeyHolder, String... keyColumnNames) {
                return executeUpdate(generatedKeyHolder);
            }

            private int executeUpdate(KeyHolder keyHolder) {
                if (query.startsWith("INSERT INTO question (")) {
                    long id = questionSeq.incrementAndGet();
                    var row = new QuestionRow();
                    row.id = id;
                    row.title = (String) params.get("title");
                    row.content = (String) params.get("content");
                    row.tags = (String) params.get("tags");
                    row.difficulty = (Integer) params.get("difficulty");
                    questions.put(id, row);
                    keyHolder.getKeyList().add(Map.of("GENERATED_KEY", id));
                    return 1;
                }
                if (query.startsWith("UPDATE question SET title = :title")) {
                    var row = questions.get((Long) params.get("id"));
                    row.title = (String) params.get("title");
                    row.content = (String) params.get("content");
                    row.tags = (String) params.get("tags");
                    row.difficulty = (Integer) params.get("difficulty");
                    row.draftVersion += 1;
                    return 1;
                }
                if (query.startsWith("INSERT INTO question_draft_case_set")) {
                    caseSets.put((Long) params.get("id"), new CaseSetRow(
                            (String) params.get("manifest"),
                            (Integer) params.get("time"),
                            (Integer) params.get("memory")));
                    return 1;
                }
                if (query.startsWith("UPDATE question SET draft_version = draft_version + 1")) {
                    questions.get((Long) params.get("id")).draftVersion += 1;
                    return 1;
                }
                if (query.startsWith("INSERT INTO question_revision")) {
                    long revId = revisionSeq.incrementAndGet();
                    revisions.put(revId, new RevisionRow(
                            revId,
                            (Long) params.get("id"),
                            (Integer) params.get("draft"),
                            (String) params.get("title"),
                            (String) params.get("content"),
                            (String) params.get("tags"),
                            (Integer) params.get("difficulty"),
                            (String) params.get("manifest"),
                            (Integer) params.get("time"),
                            (Integer) params.get("memory")));
                    keyHolder.getKeyList().add(Map.of("GENERATED_KEY", revId));
                    return 1;
                }
                if (query.startsWith("UPDATE question SET publication_status = :status")) {
                    var row = questions.get((Long) params.get("id"));
                    long expected = (Long) params.get("expected");
                    if (row == null || row.publicationVersion != expected) {
                        return 0;
                    }
                    row.publicationStatus = (Integer) params.get("status");
                    row.publishedRevisionId = (Long) params.get("revision");
                    row.publicationVersion += 1;
                    return 1;
                }
                if (query.startsWith("INSERT INTO question_stat_applied")) {
                    if (simulateDuplicateOnStatInsert.compareAndSet(true, false)) {
                        throw new DuplicateKeyException("duplicate submit_id");
                    }
                    stats.put((Long) params.get("submit"), new StatRow(
                            (Long) params.get("event"),
                            (Long) params.get("question"),
                            (Boolean) params.get("accepted")));
                    return 1;
                }
                if (query.startsWith("UPDATE question SET submit_num = submit_num + 1")) {
                    var row = questions.get((Long) params.get("id"));
                    if (row != null) {
                        row.submitNum += 1;
                        row.acceptedNum += (Integer) params.get("accepted");
                    }
                    return 1;
                }
                throw new IllegalStateException("Unhandled update SQL: " + query);
            }

            private List<Map<String, Object>> executeSelect() {
                if (query.startsWith("SELECT id, title, content, tags, difficulty, draft_version")) {
                    var row = questions.get((Long) params.get("id"));
                    if (row == null) {
                        return List.of();
                    }
                    Map<String, Object> map = new LinkedHashMap<>();
                    map.put("id", row.id);
                    map.put("title", row.title);
                    map.put("content", row.content);
                    map.put("tags", row.tags);
                    map.put("difficulty", row.difficulty);
                    map.put("draftVersion", row.draftVersion);
                    map.put("publicationVersion", row.publicationVersion);
                    map.put("publicationStatus", row.publicationStatus);
                    map.put("publishedRevisionId", row.publishedRevisionId);
                    return List.of(map);
                }
                if (query.startsWith("SELECT case_manifest, time_limit_ms, memory_limit_kib"
                        + " FROM question_draft_case_set")) {
                    var cs = caseSets.get((Long) params.get("id"));
                    return cs == null ? List.of() : List.of(Map.of(
                            "caseManifest", cs.caseManifest(),
                            "timeLimitMs", cs.timeLimitMs(),
                            "memoryLimitKib", cs.memoryLimitKib()));
                }
                if (query.startsWith("SELECT id FROM question_revision WHERE question_id = :id")) {
                    long qid = (Long) params.get("id");
                    int version = (Integer) params.get("version");
                    return revisions.values().stream()
                            .filter(r -> r.questionId() == qid && r.sourceDraftVersion() == version)
                            .map(r -> Map.<String, Object>of("value", r.id()))
                            .toList();
                }
                if (query.startsWith("SELECT published_revision_id FROM question")) {
                    var row = questions.get((Long) params.get("id"));
                    if (row == null || row.publicationStatus != 1 || row.publishedRevisionId == null) {
                        return List.of();
                    }
                    return List.of(Map.of("value", row.publishedRevisionId));
                }
                if (query.startsWith("SELECT case_manifest, time_limit_ms, memory_limit_kib FROM question_revision")) {
                    var rev = revisions.get((Long) params.get("revision"));
                    if (rev == null || rev.questionId() != (Long) params.get("id")) {
                        return List.of();
                    }
                    return List.of(Map.of(
                            "caseManifest", rev.caseManifest(),
                            "timeLimitMs", rev.timeLimitMs(),
                            "memoryLimitKib", rev.memoryLimitKib()));
                }
                if (query.startsWith("SELECT id, published_revision_id, submit_num, accepted_num"
                        + "\nFROM question WHERE id = :id")) {
                    var row = questions.get((Long) params.get("id"));
                    if (row == null || row.publicationStatus != 1) {
                        return List.of();
                    }
                    return List.of(Map.of(
                            "id", row.id,
                            "publishedRevisionId", row.publishedRevisionId,
                            "submitNum", row.submitNum,
                            "acceptedNum", row.acceptedNum));
                }
                if (query.startsWith("SELECT title, content, tags, difficulty, time_limit_ms, memory_limit_kib")) {
                    var rev = revisions.get((Long) params.get("revision"));
                    if (rev == null || rev.questionId() != (Long) params.get("id")) {
                        return List.of();
                    }
                    return List.of(Map.of(
                            "title", rev.title(),
                            "content", rev.content(),
                            "tags", rev.tags(),
                            "difficulty", rev.difficulty(),
                            "time_limit_ms", rev.timeLimitMs(),
                            "memory_limit_kib", rev.memoryLimitKib()));
                }
                if (query.startsWith("SELECT id, published_revision_id, submit_num, accepted_num"
                        + "\nFROM question WHERE publication_status = 1")) {
                    int size = (Integer) params.get("size");
                    long offset = (Long) params.get("offset");
                    return questions.values().stream()
                            .filter(q -> q.publicationStatus == 1)
                            .skip(offset)
                            .limit(size)
                            .map(q -> Map.<String, Object>of(
                                    "id", q.id,
                                    "publishedRevisionId", q.publishedRevisionId,
                                    "submitNum", q.submitNum,
                                    "acceptedNum", q.acceptedNum))
                            .toList();
                }
                if (query.startsWith("SELECT id, title, tags, difficulty FROM question_revision")) {
                    Collection<?> ids = (Collection<?>) params.get("ids");
                    return revisions.values().stream()
                            .filter(r -> ids.contains(r.id()))
                            .map(r -> Map.<String, Object>of(
                                    "id", r.id(),
                                    "title", r.title(),
                                    "tags", r.tags(),
                                    "difficulty", r.difficulty()))
                            .toList();
                }
                if (query.equals("SELECT COUNT(*) FROM question WHERE publication_status = 1")) {
                    long count = questions.values().stream().filter(q -> q.publicationStatus == 1).count();
                    return List.of(Map.of("value", count));
                }
                if (query.startsWith("SELECT q.id, q.published_revision_id, r.title, r.tags")) {
                    int size = (Integer) params.get("size");
                    long offset = (Long) params.get("offset");
                    return filterPublished().stream().skip(offset).limit(size).toList();
                }
                if (query.startsWith("SELECT COUNT(*) FROM question q JOIN question_revision r")) {
                    return List.of(Map.of("value", (long) filterPublished().size()));
                }
                if (query.startsWith("SELECT id, title, draft_version, publication_version")) {
                    int size = (Integer) params.get("size");
                    long offset = (Long) params.get("offset");
                    return questions.values().stream().skip(offset).limit(size).map(q -> {
                        Map<String, Object> row = new LinkedHashMap<>();
                        row.put("id", Long.toString(q.id));
                        row.put("title", q.title);
                        row.put("draft_version", q.draftVersion);
                        row.put("publication_version", q.publicationVersion);
                        row.put("publication_status", q.publicationStatus);
                        row.put("published_revision_id",
                                q.publishedRevisionId == null ? null : Long.toString(q.publishedRevisionId));
                        return row;
                    }).toList();
                }
                if (query.equals("SELECT COUNT(*) FROM question")) {
                    return List.of(Map.of("value", (long) questions.size()));
                }
                if (query.startsWith("SELECT event_id, question_id, accepted FROM question_stat_applied")) {
                    var stat = stats.get((Long) params.get("id"));
                    return stat == null ? List.of() : List.of(Map.of(
                            "eventId", stat.eventId(),
                            "questionId", stat.questionId(),
                            "accepted", stat.accepted()));
                }
                if (query.startsWith("SELECT submit_id FROM question_stat_applied")) {
                    Collection<?> ids = (Collection<?>) params.get("ids");
                    return stats.keySet().stream().filter(ids::contains)
                            .map(id -> Map.<String, Object>of("value", id)).toList();
                }
                throw new IllegalStateException("Unhandled select SQL: " + query);
            }

            private List<Map<String, Object>> filterPublished() {
                String title = (String) params.get("title");
                String tag = (String) params.get("tag");
                Integer difficulty = (Integer) params.get("difficulty");
                List<Map<String, Object>> matches = new ArrayList<>();
                for (QuestionRow q : questions.values()) {
                    if (q.publicationStatus != 1 || q.publishedRevisionId == null) {
                        continue;
                    }
                    RevisionRow r = revisions.get(q.publishedRevisionId);
                    if (title != null && !r.title().contains(title)) {
                        continue;
                    }
                    if (tag != null && !r.tags().contains("\"" + tag + "\"")) {
                        continue;
                    }
                    if (difficulty != null && r.difficulty() != difficulty) {
                        continue;
                    }
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("id", Long.toString(q.id));
                    row.put("published_revision_id", q.publishedRevisionId);
                    row.put("title", r.title());
                    row.put("tags", r.tags());
                    row.put("difficulty", r.difficulty());
                    row.put("submit_num", q.submitNum);
                    row.put("accepted_num", q.acceptedNum);
                    matches.add(row);
                }
                return matches;
            }
        }

        private static <T> T convertRow(Map<String, Object> row, Class<T> type) {
            if (type == Long.class || type == String.class || type == Boolean.class || type == Integer.class) {
                return type.cast(row.values().iterator().next());
            }
            try {
                var constructor = type.getDeclaredConstructors()[0];
                constructor.setAccessible(true);
                RecordComponent[] components = type.getRecordComponents();
                Object[] args = new Object[components.length];
                for (int i = 0; i < components.length; i++) {
                    args[i] = row.get(components[i].getName());
                }
                @SuppressWarnings("unchecked")
                T instance = (T) constructor.newInstance(args);
                return instance;
            } catch (ReflectiveOperationException exception) {
                throw new IllegalStateException(exception);
            }
        }

        private static ResultSet resultSet(Map<String, Object> row) {
            return (ResultSet) Proxy.newProxyInstance(
                    ResultSet.class.getClassLoader(),
                    new Class<?>[] {ResultSet.class},
                    (proxy, method, args) -> {
                        String key = (String) args[0];
                        Object value = row.get(key);
                        return switch (method.getName()) {
                            case "getString" -> value == null ? null : value.toString();
                            case "getLong" -> value == null ? 0L : ((Number) value).longValue();
                            case "getInt" -> value == null ? 0 : ((Number) value).intValue();
                            case "getBoolean" -> Boolean.TRUE.equals(value);
                            default -> value;
                        };
                    });
        }

        private record Mapped<T>(List<T> items) implements MappedQuerySpec<T> {
            @Override
            public Stream<T> stream() {
                return items.stream();
            }

            @Override
            public List<T> list() {
                return items;
            }

            @Override
            public Set<T> set() {
                return Set.copyOf(items);
            }

            @Override
            public T single() {
                if (items.size() != 1) {
                    throw new IllegalStateException("Expected 1 item, got " + items.size());
                }
                return items.getFirst();
            }

            @Override
            public Optional<T> optional() {
                return items.isEmpty() ? Optional.empty() : Optional.of(items.getFirst());
            }
        }
    }
}
