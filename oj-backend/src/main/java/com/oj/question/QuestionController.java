package com.oj.question;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.oj.common.Api;
import com.oj.common.InternalAccess;
import com.oj.user.Sessions;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@org.springframework.context.annotation.Profile("!distributed | question")
@RestController
@SecurityRequirement(name = "bearerAuth")
public class QuestionController {
    private static final String AUTHORIZATION = "Authorization";
    private static final String INTERNAL = "X-Internal-Token";
    private final QuestionService questions;
    private final Sessions sessions;
    private final InternalAccess internal;

    public QuestionController(QuestionService questions, Sessions sessions, InternalAccess internal) {
        this.questions = questions;
        this.sessions = sessions;
        this.internal = internal;
    }

    @Operation(summary = "查询公开题库", tags = "公开题库",
            description = "仅包含已发布题目，支持标题、标签、难度筛选和分页。")
    @GetMapping("/api/question/list")
    ResponseEntity<?> list(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                           @Parameter(description = "标题关键词") @RequestParam(defaultValue = "") String title,
                           @Parameter(description = "题目标签") @RequestParam(defaultValue = "") String tag,
                           @Parameter(description = "难度编号，取 0、1 或 2", schema = @Schema(minimum = "0", maximum = "2"))
                           @RequestParam(required = false) Integer difficulty,
                           @Parameter(description = "页码，从 1 开始", schema = @Schema(minimum = "1"))
                           @RequestParam(defaultValue = "1") int current,
                           @Parameter(description = "每页数量，取 1–100", schema = @Schema(minimum = "1", maximum = "100"))
                           @RequestParam(defaultValue = "20") int pageSize) {
        sessions.require(auth);
        byte[] cachedJson = questions.cachedListJson(title, tag, difficulty, current, pageSize);
        if (cachedJson != null) {
            return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(cachedJson);
        }
        return ResponseEntity.ok(Api.ok(questions.list(title, tag, difficulty, current, pageSize)));
    }

    @Operation(summary = "查看已发布题目", tags = "公开题库",
            description = "返回题面、可见样例、时间和内存限制。未发布、已下架或不存在时返回 404。")
    @GetMapping("/api/question/{id}")
    Api.Result<?> detail(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                         @Parameter(description = "题目 ID。" + Api.ID_DESCRIPTION, example = "1001",
                                 schema = @Schema(pattern = Api.ID_PATTERN))
                         @PathVariable String id) {
        sessions.require(auth);
        return Api.ok(questions.publicDetail(Api.id(id)));
    }

    @Operation(summary = "创建题目草稿", tags = "题目管理",
            description = "仅管理员可用。必填题名、题面、标签数组和难度。返回 201，Location 指向草稿详情。")
    @PostMapping("/api/question")
    ResponseEntity<Api.Result<QuestionService.Metadata>> create(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @RequestBody QuestionService.Fields request) {
        var result = questions.create(sessions.requireAdmin(auth).id(), request);
        return ResponseEntity.created(URI.create("/api/question/admin/" + result.questionId() + "/draft"))
                .body(Api.ok(result));
    }

    @Operation(summary = "查看题目草稿", tags = "题目管理",
            description = "仅管理员可用。includeCases 为 true 时返回草稿用例及预期输出。")
    @GetMapping("/api/question/admin/{id}/draft")
    ResponseEntity<Api.Result<Map<String, Object>>> draft(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @Parameter(description = "题目 ID。" + Api.ID_DESCRIPTION, example = "1001",
                    schema = @Schema(pattern = Api.ID_PATTERN))
            @PathVariable String id,
            @Parameter(description = "是否读取草稿用例和预期输出，默认不读取")
            @RequestParam(defaultValue = "false") boolean includeCases) {
        sessions.requireAdmin(auth);
        var view = questions.inspect(Api.id(id), includeCases);
        var metadata = view.metadata();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("questionId", metadata.questionId());
        data.put("draftVersion", metadata.draftVersion());
        data.put("publicationVersion", metadata.publicationVersion());
        data.put("publicationStatus", metadata.publicationStatus());
        data.put("publishedRevisionId", metadata.publishedRevisionId());
        data.put("title", view.title());
        data.put("content", view.content());
        data.put("tags", view.tags());
        data.put("difficulty", view.difficulty());
        data.put("caseCount", view.caseCount());
        data.put("timeLimitMs", view.timeLimitMs());
        data.put("memoryLimitKiB", view.memoryLimitKiB());
        if (includeCases) {
            data.put("cases", view.cases());
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Api.ok(data));
    }

    @Operation(summary = "分页查询管理端题目", tags = "题目管理",
            description = "仅管理员可用。包含草稿、已发布和已下架状态。")
    @GetMapping("/api/question/admin/list")
    ResponseEntity<Api.Result<QuestionService.DraftPage>> drafts(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @Parameter(description = "页码，从 1 开始", schema = @Schema(minimum = "1"))
            @RequestParam(defaultValue = "1") int current,
            @Parameter(description = "每页数量，取 1–100", schema = @Schema(minimum = "1", maximum = "100"))
            @RequestParam(defaultValue = "20") int pageSize) {
        sessions.requireAdmin(auth);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Api.ok(questions.listDrafts(current,
                pageSize)));
    }

    @Operation(summary = "更新题目草稿", tags = "题目管理",
            description = "仅管理员可用。先读取草稿版本，并提交完整题面字段。版本过期返回 409。")
    @PutMapping("/api/question/{id}/draft")
    Api.Result<?> edit(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                       @Parameter(description = "题目 ID。" + Api.ID_DESCRIPTION, example = "1001",
                               schema = @Schema(pattern = Api.ID_PATTERN))
                       @PathVariable String id,
                       @RequestBody EditRequest request) {
        sessions.requireAdmin(auth);
        var fields = new QuestionService.Fields(request.title(), request.content(), request.tags(),
                request.difficulty());
        int version = questions.update(Api.id(id), request.expectedDraftVersion(), fields);
        return Api.ok(Map.of("draftVersion", version));
    }

    @Operation(summary = "替换草稿判题用例", tags = "题目管理",
            description = """
                    仅管理员可用。先读取草稿版本，再全量提交 1–16 个按执行顺序排列的用例和运行限制。
                    整单预算 11,000 + 用例数 × (timeLimitMs + 500) 不得超过 60,000 毫秒。
                    输入和预期输出分别累计最多 1 MiB，请求体最多 16 MiB。
                    """)
    @PutMapping("/api/question/{id}/draft/cases")
    Api.Result<?> cases(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                        @Parameter(description = "题目 ID。" + Api.ID_DESCRIPTION, example = "1001",
                                schema = @Schema(pattern = Api.ID_PATTERN))
                        @PathVariable String id,
                        @RequestBody QuestionService.CasesRequest request) {
        sessions.requireAdmin(auth);
        return Api.ok(questions.replaceCases(Api.id(id), request));
    }

    @Operation(summary = "发布题目版本", tags = "题目管理",
            description = "仅管理员可用。先配置有效用例，再提交最新的草稿和发布版本号。版本冲突返回 409。")
    @PostMapping("/api/question/{id}/publish")
    Api.Result<?> publish(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                          @Parameter(description = "题目 ID。" + Api.ID_DESCRIPTION, example = "1001",
                                  schema = @Schema(pattern = Api.ID_PATTERN))
                          @PathVariable String id,
                          @RequestBody QuestionService.PublishRequest request) {
        return Api.ok(questions.publish(Api.id(id), sessions.requireAdmin(auth).id(), request));
    }

    @Operation(summary = "下架题目", tags = "题目管理",
            description = "仅管理员可用。题目须曾经发布，并提交最新的发布版本号。已受理提交仍使用原版本。")
    @PostMapping("/api/question/{id}/offline")
    Api.Result<?> offline(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                          @Parameter(description = "题目 ID。" + Api.ID_DESCRIPTION, example = "1001",
                                  schema = @Schema(pattern = Api.ID_PATTERN))
                          @PathVariable String id,
                          @RequestBody OfflineRequest request) {
        sessions.requireAdmin(auth);
        if (request.expectedPublicationVersion() == null) {
            throw Api.badRequest();
        }
        return Api.ok(questions.offline(Api.id(id), request.expectedPublicationVersion()));
    }

    @GetMapping("/inner/question/{id}/published-revision")
    Api.Result<?> currentRevision(@RequestHeader(value = INTERNAL, required = false) String token,
                                  @PathVariable String id) {
        internal.require(token);
        return Api.ok(Map.of("questionId", id, "revisionId", Long.toString(questions.publishedRevision(Api.id(id)))));
    }

    @GetMapping("/inner/question/{id}/contest-statement")
    Api.Result<QuestionService.ContestStatement> contestStatement(
            @RequestHeader(value = INTERNAL, required = false) String token, @PathVariable String id) {
        internal.require(token);
        return Api.ok(questions.contestStatement(Api.id(id)));
    }

    @GetMapping("/inner/question/{id}/revisions/{revisionId}/cases")
    Api.Result<?> revisionCases(@RequestHeader(value = INTERNAL, required = false) String token,
                                @PathVariable String id, @PathVariable String revisionId) {
        internal.require(token);
        var spec = questions.executionSpec(Api.id(id), Api.id(revisionId));
        return Api.ok(Map.of("questionId", id, "revisionId", revisionId, "cases", spec.cases()));
    }

    @GetMapping("/inner/question/{id}/revisions/{revisionId}")
    Api.Result<?> revisionMetadata(@RequestHeader(value = INTERNAL, required = false) String token,
                                   @PathVariable String id, @PathVariable String revisionId) {
        internal.require(token);
        return Api.ok(questions.revisionSpec(Api.id(id), Api.id(revisionId)));
    }

    @PostMapping("/inner/question/stat-applied/lookup")
    Api.Result<?> applied(@RequestHeader(value = INTERNAL, required = false) String token,
                          @RequestBody LookupRequest request) {
        internal.require(token);
        if (request.submitIds() == null || request.submitIds().size() > 100) {
            throw Api.badRequest();
        }
        return Api.ok(Map.of("appliedSubmitIds", questions.appliedIds(request.submitIds().stream()
                .map(Api::id).toList())));
    }

    @Schema(requiredProperties = {"expectedDraftVersion", "title", "content", "tags", "difficulty"})
    record EditRequest(
            @Schema(description = "最近读取的草稿版本号", minimum = "1", example = "1") int expectedDraftVersion,
            @Schema(description = "非空白题目标题", minLength = 1, maxLength = 512) String title,
            @Schema(description = "非空白 Markdown 题面，最多 262,144 个 UTF-8 字节", minLength = 1) String content,
            @ArraySchema(arraySchema = @Schema(description = "标签数组，可为空"), maxItems = 20,
                    uniqueItems = true, schema = @Schema(minLength = 1, maxLength = 32))
            List<String> tags,
            @Schema(description = "难度编号，取 0、1 或 2", minimum = "0", maximum = "2") Integer difficulty) {
    }

    @Schema(requiredProperties = "expectedPublicationVersion")
    record OfflineRequest(
            @Schema(description = "最近读取的发布版本号", minimum = "0", maximum = "4294967295", example = "1")
            Long expectedPublicationVersion) {
    }

    record LookupRequest(List<String> submitIds) {
    }

    @PostMapping("/inner/question/stat-applied")
    Api.Result<?> applyStatistics(@RequestHeader(value = INTERNAL, required = false) String token,
                                  @RequestBody StatisticsRequest request) {
        internal.require(token);
        if (request.accepted() == null) {
            throw Api.badRequest();
        }
        questions.applyStatistics(Api.id(request.submitId()), Api.id(request.eventId()),
                Api.id(request.questionId()), request.accepted());
        return Api.ok(null);
    }

    record StatisticsRequest(String submitId, String eventId, String questionId, Boolean accepted) {
    }
}
