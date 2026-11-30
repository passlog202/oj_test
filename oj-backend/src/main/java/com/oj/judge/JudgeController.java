package com.oj.judge;


import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.oj.common.Api;
import com.oj.user.Sessions;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@org.springframework.context.annotation.Profile("!distributed | judge")
@RestController
@Tag(name = "判题与提交")
@SecurityRequirement(name = "bearerAuth")
@RequestMapping("/api/judge")
public class JudgeController {
    private static final String AUTHORIZATION = "Authorization";
    private final JudgeRepository submissions;
    private final Sessions sessions;
    private final SubmitCodeService submitCode;
    private final SandboxClient sandbox;

    public JudgeController(JudgeRepository submissions, Sessions sessions, SubmitCodeService submitCode,
                           SandboxClient sandbox) {
        this.submissions = submissions;
        this.sessions = sessions;
        this.submitCode = submitCode;
        this.sandbox = sandbox;
    }

    @Operation(summary = "查询已启用编程语言")
    @GetMapping("/languages")
    ResponseEntity<Api.Result<List<LanguageView>>> languages(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth) {
        sessions.require(auth);
        if (!sandbox.configured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        var languages = submissions.languages().stream()
                .filter(language -> sandbox.accepts(language.code(), language.imageDigest()))
                .map(language -> new LanguageView(language.code(), language.displayName(), language.toolchainVersion()))
                .toList();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Api.ok(languages));
    }

    @Operation(summary = "提交代码",
            description = """
                    先登录，从公开题库取得已发布题目的 ID。必须填写 Idempotency-Key 请求头，
                    并在 JSON 中填写 questionId、language 和 code。language 必须是已启用的语言编码，源码不得为空白。
                    受理后返回 202 和状态查询地址。重试请保留原幂等键和完全相同的 JSON 字段值。
                    """)
    @ApiResponse(responseCode = "202", description = "提交已受理，或返回同一幂等请求的原提交",
            useReturnTypeSchema = true,
            headers = @Header(name = "Location", description = "用于轮询的状态查询路径"))
    @ApiResponse(responseCode = "409", description = "同一幂等键已用于不同请求，原因码 IDEMPOTENCY_KEY_REUSED")
    @ApiResponse(responseCode = "400", description = "缺少幂等键或请求字段，或键、题目 ID、语言、源码不合法")
    @ApiResponse(responseCode = "401", description = "请先登录，并在授权弹窗中填写令牌")
    @ApiResponse(responseCode = "404", description = "题目不存在、未发布或已下架")
    @ApiResponse(responseCode = "503", description = "服务繁忙或依赖不可用",
            headers = @Header(name = "Retry-After", description = "建议等待的秒数",
                    schema = @Schema(type = "integer")))
    @PostMapping("/submit")
    ResponseEntity<Api.Result<Map<String, String>>> submit(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @Parameter(required = true, example = "submit-demo-001",
                    description = "必填。1–64 个字母、数字、点、下划线或连字符；发起新提交时更换该值。",
                    schema = @Schema(pattern = SubmitCodeService.IDEMPOTENCY_KEY_PATTERN,
                            minLength = 1, maxLength = 64))
            @RequestHeader("Idempotency-Key") String key, @RequestBody SubmitCodeRequest request) {
        return submitCode.submit(sessions.require(auth).id(), key, request, null);
    }

    @Operation(summary = "轮询判题状态",
            description = "本人或管理员可查询。排队或判题中时 judgeInfo 为 null，终态返回判题结果。")
    @GetMapping("/status/{id}")
    ResponseEntity<Api.Result<StatusView>> status(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                                                  @Parameter(description = "填写受理响应中的提交 ID。" + Api.ID_DESCRIPTION,
                                                          example = "2001", schema = @Schema(pattern = Api.ID_PATTERN))
                                                  @PathVariable String id) {
        var view = visible(auth, Api.id(id));
        var data = new StatusView(view.submitId(), view.status(), view.judgeInfo());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Api.ok(data));
    }

    @Operation(summary = "查看提交详情",
            description = "本人或管理员可查询。返回题目、语言、UTC 提交时间和判题结果。")
    @GetMapping("/detail/{id}")
    ResponseEntity<Api.Result<DetailView>> detail(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                                                  @Parameter(description = "填写受理响应中的提交 ID。" + Api.ID_DESCRIPTION,
                                                          example = "2001", schema = @Schema(pattern = Api.ID_PATTERN))
                                                  @PathVariable String id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Api.ok(detail(visible(auth, Api.id(id)))));
    }

    @Operation(summary = "分页查询我的提交",
            description = "支持按题目和判题状态筛选，最新提交在前。")
    @GetMapping("/list")
    Api.Result<?> list(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                       @Parameter(description = "按题目 ID 筛选，省略时查询所有题目。", example = "1001",
                               schema = @Schema(pattern = Api.ID_PATTERN))
                       @RequestParam(required = false) String questionId,
                       @Parameter(description = "按判题状态筛选，省略时查询所有状态")
                       @RequestParam(required = false) Verdict status,
                       @Parameter(description = "页码，从 1 开始", schema = @Schema(minimum = "1"))
                       @RequestParam(defaultValue = "1") int current,
                       @Parameter(description = "每页数量，取 1–100", schema = @Schema(minimum = "1", maximum = "100"))
                       @RequestParam(defaultValue = "20") int pageSize) {
        return Api.ok(page(sessions.require(auth).id(), questionId, status, current, pageSize));
    }

    @Operation(summary = "分页查询全站提交",
            description = "仅管理员可用。支持按题目和判题状态筛选。")
    @GetMapping("/list/all")
    Api.Result<?> listAll(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                          @Parameter(description = "按题目 ID 筛选，省略时查询所有题目。", example = "1001",
                                  schema = @Schema(pattern = Api.ID_PATTERN))
                          @RequestParam(required = false) String questionId,
                          @Parameter(description = "按判题状态筛选，省略时查询所有状态")
                          @RequestParam(required = false) Verdict status,
                          @Parameter(description = "页码，从 1 开始", schema = @Schema(minimum = "1"))
                          @RequestParam(defaultValue = "1") int current,
                          @Parameter(description = "每页数量，取 1–100", schema = @Schema(minimum = "1", maximum = "100"))
                          @RequestParam(defaultValue = "20") int pageSize) {
        sessions.requireAdmin(auth);
        return Api.ok(page(null, questionId, status, current, pageSize));
    }

    private Map<String, Object> page(Long user, String question, Verdict verdict, int current, int pageSize) {
        if (current < 1 || pageSize < 1 || pageSize > 100) {
            throw Api.badRequest();
        }
        Long questionId = question == null ? null : Api.id(question);
        Integer status = verdict == null ? null : verdict.value();
        var rows = submissions.list(user, questionId, status, pageSize, (current - 1L) * pageSize);
        return Map.of("records", rows.stream().map(JudgeController::detail).toList(),
                "total", submissions.count(user, questionId, status), "current", current, "pageSize", pageSize);
    }

    private JudgeRepository.SubmissionView visible(String auth, long id) {
        var user = sessions.require(auth);
        var view = submissions.view(id).orElseThrow(Api::notFound);
        if (user.id() != view.userId() && !"admin".equals(user.role())) {
            throw Api.notFound();
        }
        return view;
    }

    private static DetailView detail(JudgeRepository.SubmissionView view) {
        return new DetailView(view.submitId(), view.questionId(), view.status(), view.language(), view.judgeInfo(),
                view.createdAt(), view.contestId());
    }

    record LanguageView(String code, String displayName, String toolchainVersion) {
    }

    record StatusView(String submitId, Verdict status, Judgement.Info judgeInfo) {
    }

    record DetailView(String submitId, String questionId, Verdict status, String language,
                      Judgement.Info judgeInfo, String createdAt,
                      @JsonInclude(JsonInclude.Include.NON_NULL) String contestId) {
    }
}
