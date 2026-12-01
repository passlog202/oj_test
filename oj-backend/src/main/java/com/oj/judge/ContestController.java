package com.oj.judge;

import java.net.URI;
import java.util.Map;

import com.oj.common.Api;
import com.oj.judge.ContestModels.CreateRequest;
import com.oj.judge.ContestModels.Detail;
import com.oj.judge.ContestModels.Page;
import com.oj.judge.ContestModels.PublishRequest;
import com.oj.judge.ContestModels.Summary;
import com.oj.question.QuestionService.ContestStatement;
import com.oj.user.Sessions;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Profile("!distributed | judge")
@RestController
@Tag(name = "定时竞赛")
@SecurityRequirement(name = "bearerAuth")
@RequestMapping("/api/contest")
class ContestController {
    private static final String AUTHORIZATION = "Authorization";
    private final ContestService contests;
    private final SubmitCodeService submissions;
    private final Sessions sessions;

    ContestController(ContestService contests, SubmitCodeService submissions, Sessions sessions) {
        this.contests = contests;
        this.submissions = submissions;
        this.sessions = sessions;
    }

    @Operation(summary = "创建竞赛草稿")
    @PostMapping
    ResponseEntity<Api.Result<Summary>> create(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                                               @RequestBody CreateRequest request) {
        var contest = contests.create(sessions.requireAdmin(auth).id(), request);
        return ResponseEntity.created(URI.create("/api/contest/" + contest.id())).body(Api.ok(contest));
    }

    @Operation(summary = "发布竞赛并固定题目版本")
    @PostMapping("/{id}/publish")
    Api.Result<Summary> publish(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                                @PathVariable String id, @RequestBody PublishRequest request) {
        sessions.requireAdmin(auth);
        return Api.ok(contests.publish(Api.id(id), request.expectedVersion()));
    }

    @Operation(summary = "赛后解榜")
    @PostMapping("/{id}/unfreeze")
    Api.Result<Summary> unfreeze(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                                 @PathVariable String id) {
        sessions.requireAdmin(auth);
        return Api.ok(contests.unfreeze(Api.id(id)));
    }

    @GetMapping("/list")
    ResponseEntity<Api.Result<Page<Summary>>> list(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @RequestParam(defaultValue = "false") boolean includeDrafts,
            @RequestParam(defaultValue = "1") int current, @RequestParam(defaultValue = "20") int pageSize) {
        if (includeDrafts) {
            sessions.requireAdmin(auth);
        } else {
            sessions.require(auth);
        }
        return uncached(contests.list(includeDrafts, current, pageSize));
    }

    @GetMapping("/{id}")
    ResponseEntity<Api.Result<Detail>> detail(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                                             @PathVariable String id) {
        var user = sessions.require(auth);
        return uncached(contests.detail(Api.id(id), user.id(), "admin".equals(user.role())));
    }

    @GetMapping("/{id}/questions/{questionId}")
    ResponseEntity<Api.Result<ContestStatement>> statement(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @PathVariable String id, @PathVariable String questionId) {
        sessions.require(auth);
        return uncached(contests.statement(Api.id(id), Api.id(questionId)));
    }

    @PostMapping("/{id}/join")
    Api.Result<Map<String, Boolean>> join(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                                         @PathVariable String id) {
        contests.join(Api.id(id), sessions.require(auth).id());
        return Api.ok(Map.of("joined", true));
    }

    @PostMapping("/{id}/submit")
    ResponseEntity<Api.Result<Map<String, String>>> submit(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @RequestHeader("Idempotency-Key") String key, @PathVariable String id,
            @RequestBody SubmitCodeRequest body) {
        return submissions.submit(sessions.require(auth).id(), key, body, Api.id(id));
    }

    @GetMapping("/{id}/leaderboard")
    ResponseEntity<byte[]> leaderboard(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @PathVariable String id,
            @RequestParam(defaultValue = "1") int current, @RequestParam(defaultValue = "20") int pageSize) {
        sessions.require(auth);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.APPLICATION_JSON)
                .body(contests.leaderboardJson(Api.id(id), false, current, pageSize));
    }

    @GetMapping("/{id}/leaderboard/admin")
    ResponseEntity<byte[]> adminLeaderboard(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @PathVariable String id,
            @RequestParam(defaultValue = "1") int current, @RequestParam(defaultValue = "20") int pageSize) {
        sessions.requireAdmin(auth);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.APPLICATION_JSON)
                .body(contests.leaderboardJson(Api.id(id), true, current, pageSize));
    }

    private static <T> ResponseEntity<Api.Result<T>> uncached(T data) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Api.ok(data));
    }
}
