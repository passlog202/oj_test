package com.oj.question;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.oj.common.Api;
import com.oj.common.Db;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@org.springframework.context.annotation.Profile("!distributed | question")
@Service
public class QuestionService implements QuestionPort {
    private static final String SELECT_DRAFT = """
            SELECT id, title, content, tags, difficulty, draft_version, publication_version,
                   publication_status, published_revision_id
            FROM question WHERE id = :id
            """;
    private static final String PUBLIC_FROM = """
            FROM question q JOIN question_revision r
              ON r.question_id = q.id AND r.id = q.published_revision_id
            WHERE q.publication_status = 1
            """;
    private static final int MAX_BATCH_BYTES = 1024 * 1024;
    private static final int MAX_SUMMARY_CACHE = 4096;
    private static final int MAX_DETAIL_CACHE = 256;
    private static final int MAX_SPEC_CACHE = 512;
    private static final int MAX_CACHED_CONTENT_CHARS = 32768;
    private static final long PUBLISHED_COUNT_TTL_NANOS = 5_000_000_000L;
    private static final long PUBLIC_PAGE_TTL_NANOS = 2_000_000_000L;
    private static final int MAX_CACHED_PUBLIC_PAGE = 10;
    private static final int MAX_CACHED_PUBLIC_PAGE_SIZE = 50;
    private static final int PAGE_LOCK_STRIPES = 32;
    private final Db db;
    private final ObjectMapper json;
    private final CaseStore objects;
    private final Map<Long, RevisionSummary> summaryCache = new ConcurrentHashMap<>();
    private final Map<Long, RevisionDetail> detailCache = new ConcurrentHashMap<>();
    private final Map<RevisionKey, RevisionCases> specCache = new ConcurrentHashMap<>();
    private final Map<PageKey, CachedPage> publicPageCache = new ConcurrentHashMap<>();
    private final ReentrantLock[] pageLocks = initLocks(PAGE_LOCK_STRIPES);
    private final ReentrantLock publishedCountLock = new ReentrantLock();
    private volatile CachedCount publishedCount;

    public QuestionService(@Qualifier("questionDb") Db db, ObjectMapper json, CaseStore objects) {
        this.db = db;
        this.json = json;
        this.objects = objects;
    }

    public Metadata create(long userId, Fields fields) {
        validateFields(fields);
        var key = new GeneratedKeyHolder();
        db.sql().sql("""
                INSERT INTO question (user_id, title, content, tags, difficulty)
                VALUES (:user, :title, :content, :tags, :difficulty)
                """).param("user", userId).param("title", fields.title()).param("content", fields.content())
                .param("tags", json.writeValueAsString(fields.tags())).param("difficulty", fields.difficulty())
                .update(key);
        return draft(key.getKey().longValue(), false).metadata();
    }

    public DraftView inspect(long id, boolean includeCases) {
        DraftState snapshot = db.transactions().execute(transaction -> new DraftState(draft(id, false), caseSet(id)));
        Draft draft = snapshot.draft();
        CaseSet cases = snapshot.cases();
        List<CaseText> texts = includeCases ? cases == null ? List.of() : texts(manifest(cases.caseManifest())) : null;
        return new DraftView(draft.metadata(), draft.title(), draft.content(), tags(draft.tags()),
                draft.difficulty(), cases == null ? 0 : manifest(cases.caseManifest()).size(),
                cases == null ? null : cases.timeLimitMs(), cases == null ? null : cases.memoryLimitKib(), texts);
    }

    public int update(long id, int expectedVersion, Fields fields) {
        validateFields(fields);
        checkDraftVersion(expectedVersion);
        return db.transactions().execute(transaction -> {
            Draft current = draft(id, true);
            checkVersion(current, expectedVersion);
            db.sql().sql("""
                    UPDATE question SET title = :title, content = :content, tags = :tags,
                        difficulty = :difficulty, draft_version = draft_version + 1 WHERE id = :id
                    """).param("id", id).param("title", fields.title()).param("content", fields.content())
                    .param("tags", json.writeValueAsString(fields.tags())).param("difficulty", fields.difficulty())
                    .update();
            return expectedVersion + 1;
        });
    }

    public CasesUpdated replaceCases(long id, CasesRequest request) {
        checkDraftVersion(request.expectedDraftVersion());
        validateCases(request);
        Draft preliminary = draft(id, false);
        checkVersion(preliminary, request.expectedDraftVersion());
        var refs = new ArrayList<CaseRef>();
        for (CaseText item : request.cases()) {
            refs.add(new CaseRef(refs.size(), objects.put(item.input()), objects.put(item.expectedOutput())));
        }
        return db.transactions().execute(transaction -> {
            checkVersion(draft(id, true), request.expectedDraftVersion());
            db.sql().sql("""
                    INSERT INTO question_draft_case_set (question_id, case_manifest, time_limit_ms, memory_limit_kib)
                    VALUES (:id, :manifest, :time, :memory) AS incoming
                    ON DUPLICATE KEY UPDATE case_manifest = incoming.case_manifest,
                        time_limit_ms = incoming.time_limit_ms, memory_limit_kib = incoming.memory_limit_kib
                    """).param("id", id).param("manifest", json.writeValueAsString(refs))
                    .param("time", request.timeLimitMs()).param("memory", request.memoryLimitKiB()).update();
            db.sql().sql("UPDATE question SET draft_version = draft_version + 1 WHERE id = :id")
                    .param("id", id).update();
            return new CasesUpdated(request.expectedDraftVersion() + 1, refs.size());
        });
    }

    public Metadata publish(long id, long admin, PublishRequest request) {
        checkDraftVersion(request.expectedDraftVersion());
        if (request.expectedPublicationVersion() == null) {
            throw Api.badRequest();
        }
        checkPublicationVersion(request.expectedPublicationVersion());
        return db.transactions().execute(transaction -> {
            Draft current = draft(id, true);
            Long existing = revisionForDraft(id, request.expectedDraftVersion());
            long expected = request.expectedPublicationVersion();
            if (current.publicationStatus() == 1 && existing != null && existing.equals(current.publishedRevisionId())
                    && isReplay(current, expected)) {
                return current.metadata();
            }
            checkVersion(current, request.expectedDraftVersion());
            checkPublication(current, expected);
            if (existing == null) {
                existing = insertRevision(current, admin);
            }
            return setPublication(current, 1, existing, expected);
        });
    }

    public Metadata offline(long id, long expectedVersion) {
        checkPublicationVersion(expectedVersion);
        return db.transactions().execute(transaction -> {
            Draft current = draft(id, true);
            if (current.publicationStatus() == 2 && isReplay(current, expectedVersion)) {
                return current.metadata();
            }
            checkPublication(current, expectedVersion);
            if (current.publishedRevisionId() == null) {
                throw Api.conflict("NEVER_PUBLISHED");
            }
            return setPublication(current, 2, current.publishedRevisionId(), expectedVersion);
        });
    }

    public long publishedRevision(long questionId) {
        return db.sql().sql("""
                SELECT published_revision_id FROM question WHERE id = :id AND publication_status = 1
                """).param("id", questionId).query(Long.class).optional().orElseThrow(Api::notFound);
    }

    public ExecutionSpec executionSpec(long id, long revision) {
        var row = revisionCases(id, revision);
        return new ExecutionSpec(row.timeLimitMs(), row.memoryLimitKib(), texts(row.cases()));
    }

    public RevisionSpec revisionSpec(long id, long revision) {
        var row = revisionCases(id, revision);
        return new RevisionSpec(Long.toString(id), Long.toString(revision), "STANDARD_V1",
                row.timeLimitMs(), row.memoryLimitKib(), row.cases());
    }

    private RevisionCases revisionCases(long id, long revision) {
        RevisionKey key = new RevisionKey(id, revision);
        RevisionCases cached = specCache.get(key);
        if (cached != null) {
            return cached;
        }
        CaseSet row = db.sql().sql("""
                SELECT case_manifest, time_limit_ms, memory_limit_kib FROM question_revision
                WHERE question_id = :id AND id = :revision
                """).param("id", id).param("revision", revision).query(CaseSet.class).optional()
                .orElseThrow(Api::notFound);
        RevisionCases parsed = new RevisionCases(row.timeLimitMs(), row.memoryLimitKib(),
                List.copyOf(manifest(row.caseManifest())));
        putBounded(specCache, key, parsed, MAX_SPEC_CACHE);
        return parsed;
    }

    public PublicQuestion publicDetail(long id) {
        PublishedPointer pointer = db.sql().sql("""
                SELECT id, published_revision_id, submit_num, accepted_num
                FROM question WHERE id = :id AND publication_status = 1
                """).param("id", id).query(PublishedPointer.class).optional().orElseThrow(Api::notFound);
        long revisionId = pointer.publishedRevisionId();
        var detail = revisionDetail(id, revisionId);
        return new PublicQuestion(Long.toString(pointer.id()), detail.title(), detail.content(), detail.tags(),
                detail.difficulty(), pointer.submitNum(), pointer.acceptedNum(), detail.timeLimitMs(),
                detail.memoryLimitKiB());
    }

    @Override
    public ContestStatement contestStatement(long id) {
        long revision = publishedRevision(id);
        var detail = revisionDetail(id, revision);
        return new ContestStatement(Long.toString(id), Long.toString(revision), detail.title(), detail.content(),
                detail.timeLimitMs(), detail.memoryLimitKiB());
    }

    private RevisionDetail revisionDetail(long id, long revisionId) {
        RevisionDetail detail = detailCache.get(revisionId);
        if (detail == null) {
            detail = db.sql().sql("""
                    SELECT title, content, tags, difficulty, time_limit_ms, memory_limit_kib
                    FROM question_revision WHERE question_id = :id AND id = :revision
                    """).param("id", id).param("revision", revisionId)
                    .query((row, number) -> new RevisionDetail(row.getString("title"), row.getString("content"),
                            List.copyOf(tags(row.getString("tags"))), row.getInt("difficulty"),
                            row.getInt("time_limit_ms"), row.getInt("memory_limit_kib")))
                    .optional().orElseThrow(Api::notFound);
            if (detail.content().length() <= MAX_CACHED_CONTENT_CHARS) {
                putBounded(detailCache, revisionId, detail, MAX_DETAIL_CACHE);
            }
            putBounded(summaryCache, revisionId,
                    new RevisionSummary(revisionId, detail.title(), detail.tags(), detail.difficulty()),
                    MAX_SUMMARY_CACHE);
        }
        return detail;
    }

    public Page list(String title, String tag, Integer difficulty, int current, int pageSize) {
        if (current < 1 || pageSize < 1 || pageSize > 100 || (difficulty != null
                && (difficulty < 0 || difficulty > 2))) {
            throw Api.badRequest();
        }
        String titleFilter = title == null ? "" : title;
        String tagFilter = tag == null ? "" : tag;
        long offset = (current - 1L) * pageSize;
        if (titleFilter.isEmpty() && tagFilter.isEmpty() && difficulty == null) {
            return listUnfiltered(current, pageSize, offset);
        }
        return listFiltered(titleFilter, tagFilter, difficulty, current, pageSize, offset);
    }

    public byte[] cachedListJson(String title, String tag, Integer difficulty, int current, int pageSize) {
        if (current < 1 || pageSize < 1 || pageSize > 100 || (difficulty != null
                && (difficulty < 0 || difficulty > 2))) {
            throw Api.badRequest();
        }
        String titleFilter = title == null ? "" : title;
        String tagFilter = tag == null ? "" : tag;
        if (!titleFilter.isEmpty() || !tagFilter.isEmpty() || difficulty != null
                || current > MAX_CACHED_PUBLIC_PAGE || pageSize > MAX_CACHED_PUBLIC_PAGE_SIZE) {
            return null;
        }
        return cachedPublicPageEntry(current, pageSize, (current - 1L) * pageSize).jsonBytes();
    }

    private Page listUnfiltered(int current, int pageSize, long offset) {
        if (current <= MAX_CACHED_PUBLIC_PAGE && pageSize <= MAX_CACHED_PUBLIC_PAGE_SIZE) {
            return cachedPublicPageEntry(current, pageSize, offset).page();
        }
        return queryUnfilteredPage(current, pageSize, offset);
    }

    private CachedPage cachedPublicPageEntry(int current, int pageSize, long offset) {
        PageKey key = new PageKey(current, pageSize);
        long now = System.nanoTime();
        CachedPage cached = publicPageCache.get(key);
        if (cached != null && now < cached.expiresAtNanos()) {
            return cached;
        }
        ReentrantLock lock = pageLocks[Math.floorMod(key.hashCode(), pageLocks.length)];
        lock.lock();
        try {
            now = System.nanoTime();
            cached = publicPageCache.get(key);
            if (cached != null && now < cached.expiresAtNanos()) {
                return cached;
            }
            Page loaded = queryUnfilteredPage(current, pageSize, offset);
            byte[] encoded = json.writeValueAsBytes(Api.ok(loaded));
            CachedPage entry = new CachedPage(loaded, encoded, System.nanoTime() + PUBLIC_PAGE_TTL_NANOS);
            publicPageCache.put(key, entry);
            return entry;
        } finally {
            lock.unlock();
        }
    }

    private Page queryUnfilteredPage(int current, int pageSize, long offset) {
        var pointers = db.sql().sql("""
                SELECT id, published_revision_id, submit_num, accepted_num
                FROM question WHERE publication_status = 1
                ORDER BY create_time DESC, id DESC LIMIT :size OFFSET :offset
                """).param("size", pageSize).param("offset", offset).query(PublishedPointer.class).list();
        var missing = new HashSet<Long>();
        for (PublishedPointer pointer : pointers) {
            if (!summaryCache.containsKey(pointer.publishedRevisionId())) {
                missing.add(pointer.publishedRevisionId());
            }
        }
        Map<Long, RevisionSummary> batch = new HashMap<>();
        if (!missing.isEmpty()) {
            var loaded = db.sql().sql("""
                    SELECT id, title, tags, difficulty FROM question_revision WHERE id IN (:ids)
                    """).param("ids", missing)
                    .query((row, number) -> new RevisionSummary(row.getLong("id"), row.getString("title"),
                            List.copyOf(tags(row.getString("tags"))), row.getInt("difficulty")))
                    .list();
            for (RevisionSummary summary : loaded) {
                batch.put(summary.id(), summary);
                putBounded(summaryCache, summary.id(), summary, MAX_SUMMARY_CACHE);
            }
        }
        var records = new ArrayList<PublicQuestion>(pointers.size());
        for (PublishedPointer pointer : pointers) {
            RevisionSummary summary = summaryCache.get(pointer.publishedRevisionId());
            if (summary == null) {
                summary = batch.get(pointer.publishedRevisionId());
            }
            if (summary != null) {
                records.add(new PublicQuestion(Long.toString(pointer.id()), summary.title(), null, summary.tags(),
                        summary.difficulty(), pointer.submitNum(), pointer.acceptedNum(), null, null));
            }
        }
        long total;
        if (!pointers.isEmpty() && pointers.size() < pageSize) {
            total = offset + pointers.size();
        } else if (offset == 0 && pointers.isEmpty()) {
            total = 0L;
        } else {
            total = publishedTotal();
        }
        return new Page(records, total, current, pageSize);
    }

    private long publishedTotal() {
        long now = System.nanoTime();
        CachedCount current = publishedCount;
        if (current != null && now < current.expiresAtNanos()) {
            return current.count();
        }
        publishedCountLock.lock();
        try {
            now = System.nanoTime();
            current = publishedCount;
            if (current != null && now < current.expiresAtNanos()) {
                return current.count();
            }
            long count = db.sql().sql("SELECT COUNT(*) FROM question WHERE publication_status = 1")
                    .query(Long.class).single();
            publishedCount = new CachedCount(count, System.nanoTime() + PUBLISHED_COUNT_TTL_NANOS);
            return count;
        } finally {
            publishedCountLock.unlock();
        }
    }

    private static ReentrantLock[] initLocks(int count) {
        ReentrantLock[] locks = new ReentrantLock[count];
        for (int index = 0; index < count; index++) {
            locks[index] = new ReentrantLock();
        }
        return locks;
    }

    private Page listFiltered(String title, String tag, Integer difficulty, int current, int pageSize, long offset) {
        var conditions = new StringBuilder();
        Map<String, Object> params = new LinkedHashMap<>();
        if (!title.isEmpty()) {
            conditions.append(" AND LOCATE(:title, r.title) > 0");
            params.put("title", title);
        }
        if (!tag.isEmpty()) {
            conditions.append(" AND JSON_CONTAINS(r.tags, JSON_QUOTE(:tag))");
            params.put("tag", tag);
        }
        if (difficulty != null) {
            conditions.append(" AND r.difficulty = :difficulty");
            params.put("difficulty", difficulty);
        }
        var records = db.sql().sql("""
                SELECT q.id, q.published_revision_id, r.title, r.tags, r.difficulty, q.submit_num, q.accepted_num
                """ + PUBLIC_FROM + conditions + " ORDER BY q.create_time DESC, q.id DESC LIMIT :size OFFSET :offset")
                .params(params).param("size", pageSize).param("offset", offset).query(this::mapFilteredPublic).list();
        long total;
        if (!records.isEmpty() && records.size() < pageSize) {
            total = offset + records.size();
        } else if (offset == 0 && records.isEmpty()) {
            total = 0L;
        } else {
            total = db.sql().sql("SELECT COUNT(*) " + PUBLIC_FROM + conditions)
                    .params(params).query(Long.class).single();
        }
        return new Page(records, total, current, pageSize);
    }

    public DraftPage listDrafts(int current, int pageSize) {
        if (current < 1 || pageSize < 1 || pageSize > 100) {
            throw Api.badRequest();
        }
        var records = db.sql().sql("""
                SELECT id, title, draft_version, publication_version, publication_status, published_revision_id
                FROM question ORDER BY id DESC LIMIT :size OFFSET :offset
                """).param("size", pageSize).param("offset", (current - 1L) * pageSize)
                .query((row, index) -> new DraftListItem(row.getString("id"), row.getString("title"),
                        row.getInt("draft_version"), row.getLong("publication_version"),
                        publicationName(row.getInt("publication_status")), row.getString("published_revision_id")))
                .list();
        long total = db.sql().sql("SELECT COUNT(*) FROM question").query(Long.class).single();
        return new DraftPage(records, total, current, pageSize);
    }

    public void applyStatistics(long submitId, long eventId, long questionId, boolean accepted) {
        try {
            db.transactions().executeWithoutResult(transaction -> {
                var existing = db.sql().sql("""
                        SELECT event_id, question_id, accepted FROM question_stat_applied WHERE submit_id = :id
                        """).param("id", submitId).query(StatApplied.class).optional();
                if (existing.isPresent()) {
                    verifyStatistic(existing.get(), eventId, questionId, accepted);
                    return;
                }
                db.sql().sql("""
                        INSERT INTO question_stat_applied (submit_id, event_id, question_id, accepted)
                        VALUES (:submit, :event, :question, :accepted)
                        """).param("submit", submitId).param("event", eventId).param("question", questionId)
                        .param("accepted", accepted).update();
                db.sql().sql("""
                        UPDATE question SET submit_num = submit_num + 1, accepted_num = accepted_num + :accepted
                        WHERE id = :id
                        """).param("accepted", accepted ? 1 : 0).param("id", questionId).update();
            });
        } catch (DuplicateKeyException exception) {
            var existing = db.sql().sql("""
                    SELECT event_id, question_id, accepted FROM question_stat_applied WHERE submit_id = :id
                    """).param("id", submitId).query(StatApplied.class).optional().orElseThrow(() -> exception);
            verifyStatistic(existing, eventId, questionId, accepted);
        }
    }

    public List<String> appliedIds(List<Long> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        return db.sql().sql("SELECT submit_id FROM question_stat_applied WHERE submit_id IN (:ids)")
                .param("ids", ids).query(Long.class).list().stream().map(String::valueOf).toList();
    }

    private static void verifyStatistic(StatApplied existing, long eventId, long questionId, boolean accepted) {
        if (existing.eventId() != eventId || existing.questionId() != questionId || existing.accepted() != accepted) {
            throw new IllegalStateException("Conflicting statistics event");
        }
    }

    private PublicQuestion mapFilteredPublic(ResultSet row, int number) throws SQLException {
        long revisionId = row.getLong("published_revision_id");
        RevisionSummary summary = summaryCache.get(revisionId);
        if (summary == null) {
            summary = new RevisionSummary(revisionId, row.getString("title"),
                    List.copyOf(tags(row.getString("tags"))), row.getInt("difficulty"));
            putBounded(summaryCache, revisionId, summary, MAX_SUMMARY_CACHE);
        }
        return new PublicQuestion(row.getString("id"), summary.title(), null, summary.tags(), summary.difficulty(),
                row.getLong("submit_num"), row.getLong("accepted_num"), null, null);
    }

    private static <K, V> void putBounded(Map<K, V> cache, K key, V value, int maxEntries) {
        if (cache.size() >= maxEntries) {
            cache.clear();
        }
        cache.put(key, value);
    }

    private Draft draft(long id, boolean lock) {
        return db.sql().sql(SELECT_DRAFT + (lock ? " FOR UPDATE" : ""))
                .param("id", id).query(Draft.class).optional().orElseThrow(Api::notFound);
    }

    private CaseSet caseSet(long id) {
        return db.sql().sql("""
                SELECT case_manifest, time_limit_ms, memory_limit_kib FROM question_draft_case_set
                WHERE question_id = :id
                """).param("id", id).query(CaseSet.class).optional().orElse(null);
    }

    private Long revisionForDraft(long id, int version) {
        return db.sql().sql("""
                SELECT id FROM question_revision WHERE question_id = :id AND source_draft_version = :version
                """).param("id", id).param("version", version).query(Long.class).optional().orElse(null);
    }

    private long insertRevision(Draft current, long admin) {
        CaseSet cases = caseSet(current.id());
        if (cases == null || !fitsBudget(manifest(cases.caseManifest()).size(), cases.timeLimitMs())) {
            throw Api.conflict("DRAFT_NOT_PUBLISHABLE");
        }
        // The content-addressed files were verified before this draft was stored.
        var key = new GeneratedKeyHolder();
        db.sql().sql("""
                INSERT INTO question_revision
                  (question_id, revision_no, source_draft_version, title, content, tags, difficulty,
                   case_manifest, comparison_rule, time_limit_ms, memory_limit_kib, published_by)
                SELECT :id, COALESCE(MAX(revision_no), 0) + 1, :draft, :title, :content, :tags, :difficulty,
                       :manifest, 'STANDARD_V1', :time, :memory, :admin
                FROM question_revision WHERE question_id = :id
                """).param("id", current.id()).param("draft", current.draftVersion()).param("title", current.title())
                .param("content", current.content()).param("tags", current.tags())
                .param("difficulty", current.difficulty()).param("manifest", cases.caseManifest())
                .param("time", cases.timeLimitMs()).param("memory", cases.memoryLimitKib()).param("admin", admin)
                .update(key);
        return key.getKey().longValue();
    }

    private Metadata setPublication(Draft current, int status, long revision, long expected) {
        int updated = db.sql().sql("""
                UPDATE question SET publication_status = :status, published_revision_id = :revision,
                    publication_version = publication_version + 1
                WHERE id = :id AND publication_version = :expected
                """).param("status", status).param("revision", revision).param("id", current.id())
                .param("expected", expected).update();
        if (updated != 1) {
            throw Api.conflict("VERSION_CONFLICT");
        }
        publishedCount = null;
        publicPageCache.clear();
        return new Metadata(Long.toString(current.id()), current.draftVersion(), expected + 1,
                status == 1 ? "PUBLISHED" : "OFFLINE", Long.toString(revision));
    }

    private List<CaseText> texts(List<CaseRef> refs) {
        return refs.stream().map(ref ->
                new CaseText(objects.get(ref.inputDigest()), objects.get(ref.expectedOutputDigest()))).toList();
    }

    private List<CaseRef> manifest(String value) {
        return json.readValue(value, new TypeReference<List<CaseRef>>() { });
    }

    private List<String> tags(String value) {
        return json.readValue(value, new TypeReference<List<String>>() { });
    }

    private static void validateFields(Fields fields) {
        if (fields.title() == null || fields.title().isBlank() || length(fields.title()) > 512
                || fields.content() == null || fields.content().isBlank()
                || fields.tags() == null || fields.tags().size() > 20 || fields.difficulty() == null
                || fields.difficulty() < 0 || fields.difficulty() > 2) {
            throw Api.badRequest();
        }
        Api.utf8(fields.title(), 2048);
        Api.utf8(fields.content(), 262144);
        if (new HashSet<>(fields.tags()).size() != fields.tags().size()
                || fields.tags().stream().anyMatch(tag -> tag == null || tag.isEmpty() || length(tag) > 32)) {
            throw Api.badRequest();
        }
        fields.tags().forEach(tag -> Api.utf8(tag, 128));
    }

    private static int length(String text) {
        return text.codePointCount(0, text.length());
    }

    private static void validateCases(CasesRequest request) {
        if (request.timeLimitMs() < 1 || request.timeLimitMs() > 3000
                || request.memoryLimitKiB() < 65536 || request.memoryLimitKiB() > 262144
                || request.cases() == null || request.cases().isEmpty() || request.cases().size() > 16
                || !fitsBudget(request.cases().size(), request.timeLimitMs())) {
            throw Api.badRequest();
        }
        int inputs = 0;
        int outputs = 0;
        for (CaseText item : request.cases()) {
            if (item == null) {
                throw Api.badRequest();
            }
            inputs += Api.utf8(item.input(), 65536).length;
            outputs += Api.utf8(item.expectedOutput(), 65536).length;
        }
        if (inputs > MAX_BATCH_BYTES || outputs > MAX_BATCH_BYTES) {
            throw Api.badRequest();
        }
    }

    private static boolean fitsBudget(int cases, int timeLimitMs) {
        return 11000L + cases * (timeLimitMs + 500L) <= 60000;
    }

    private static void checkDraftVersion(int version) {
        if (version < 1) {
            throw Api.badRequest();
        }
    }

    private static void checkPublicationVersion(long version) {
        if (version < 0 || version > 4294967295L) {
            throw Api.badRequest();
        }
    }

    private static void checkVersion(Draft current, int expected) {
        if (current.draftVersion() != expected) {
            throw Api.conflict("VERSION_CONFLICT");
        }
    }

    private static void checkPublication(Draft current, long expected) {
        if (current.publicationVersion() != expected || expected == 4294967295L) {
            throw Api.conflict("VERSION_CONFLICT");
        }
    }

    private static boolean isReplay(Draft current, long expected) {
        return current.publicationVersion() == expected || current.publicationVersion() == expected + 1;
    }

    private static String publicationName(int publicationStatus) {
        return switch (publicationStatus) {
            case 0 -> "DRAFT";
            case 1 -> "PUBLISHED";
            case 2 -> "OFFLINE";
            default -> throw new IllegalStateException("Invalid publication status");
        };
    }

    private record Draft(long id, String title, String content, String tags, int difficulty, int draftVersion,
                         long publicationVersion, int publicationStatus, Long publishedRevisionId) {
        Metadata metadata() {
            return new Metadata(Long.toString(id), draftVersion, publicationVersion,
                    publicationName(publicationStatus),
                    publishedRevisionId == null ? null : publishedRevisionId.toString());
        }
    }

    private record PublishedPointer(long id, long publishedRevisionId, long submitNum, long acceptedNum) {
    }

    private record RevisionSummary(long id, String title, List<String> tags, int difficulty) {
    }

    private record RevisionDetail(String title, String content, List<String> tags, int difficulty,
                                  int timeLimitMs, int memoryLimitKiB) {
    }

    private record RevisionKey(long questionId, long revisionId) {
    }

    private record RevisionCases(int timeLimitMs, int memoryLimitKib, List<CaseRef> cases) {
    }

    private record CaseSet(String caseManifest, int timeLimitMs, int memoryLimitKib) {
    }

    private record DraftState(Draft draft, CaseSet cases) {
    }

    public record CaseRef(int index, String inputDigest, String expectedOutputDigest) {
    }

    private record StatApplied(long eventId, long questionId, boolean accepted) {
    }

    @Schema(requiredProperties = {"title", "content", "tags", "difficulty"})
    public record Fields(
            @Schema(description = "非空白题目标题", minLength = 1, maxLength = 512) String title,
            @Schema(description = "非空白 Markdown 题面，最多 262,144 个 UTF-8 字节", minLength = 1) String content,
            @ArraySchema(arraySchema = @Schema(description = "标签数组，可为空"), maxItems = 20,
                    uniqueItems = true, schema = @Schema(minLength = 1, maxLength = 32))
            List<String> tags,
            @Schema(description = "难度编号，取 0、1 或 2", minimum = "0", maximum = "2") Integer difficulty) {
    }

    @Schema(requiredProperties = {"input", "expectedOutput"})
    public record CaseText(
            @Schema(description = "标准输入，允许空字符串，最多 65,536 个 UTF-8 字节") String input,
            @Schema(description = "预期标准输出，允许空字符串，最多 65,536 个 UTF-8 字节") String expectedOutput) {
    }

    @Schema(requiredProperties = {"expectedDraftVersion", "timeLimitMs", "memoryLimitKiB", "cases"})
    public record CasesRequest(
            @Schema(description = "最近读取的草稿版本号", minimum = "1", example = "1") int expectedDraftVersion,
            @Schema(description = "单用例时间限制，毫秒", minimum = "1", maximum = "3000",
                    example = "1000") int timeLimitMs,
            @Schema(description = "运行内存限制，KiB", minimum = "65536", maximum = "262144",
                    example = "65536") int memoryLimitKiB,
            @ArraySchema(arraySchema = @Schema(description = "按执行顺序排列的完整用例列表"),
                    minItems = 1, maxItems = 16)
            List<CaseText> cases) {
    }

    @Schema(requiredProperties = {"expectedDraftVersion", "expectedPublicationVersion"})
    public record PublishRequest(
            @Schema(description = "最近读取的草稿版本号", minimum = "1", example = "2") int expectedDraftVersion,
            @Schema(description = "最近读取的发布版本号", minimum = "0", maximum = "4294967295", example = "0")
            Long expectedPublicationVersion) {
    }

    public record CasesUpdated(int draftVersion, int caseCount) {
    }

    public record Metadata(String questionId, int draftVersion, long publicationVersion, String publicationStatus,
                           String publishedRevisionId) {
    }

    public record DraftView(Metadata metadata, String title, String content, List<String> tags, int difficulty,
                            int caseCount, Integer timeLimitMs, Integer memoryLimitKiB, List<CaseText> cases) {
    }

    public record ExecutionSpec(int timeLimitMs, int memoryLimitKiB, List<CaseText> cases) {
    }

    public record RevisionSpec(String questionId, String revisionId, String comparisonRule, int timeLimitMs,
                               int memoryLimitKiB, List<CaseRef> cases) {
    }

    public record ContestStatement(String questionId, String revisionId, String title, String content,
                                   int timeLimitMs, int memoryLimitKiB) {
    }

    public record PublicQuestion(String id, String title, String content, List<String> tags, int difficulty,
                                 long submitNum, long acceptedNum,
                                 @JsonInclude(JsonInclude.Include.NON_NULL) Integer timeLimitMs,
                                 @JsonInclude(JsonInclude.Include.NON_NULL) Integer memoryLimitKiB) {
    }

    public record Page(List<PublicQuestion> records, long total, int current, int pageSize) {
    }

    public record DraftListItem(String questionId, String title, int draftVersion, long publicationVersion,
                                String publicationStatus, String publishedRevisionId) {
    }

    public record DraftPage(List<DraftListItem> records, long total, int current, int pageSize) {
    }

    private record CachedCount(long count, long expiresAtNanos) {
    }

    private record PageKey(int current, int pageSize) {
    }

    private record CachedPage(Page page, byte[] jsonBytes, long expiresAtNanos) {
    }
}
