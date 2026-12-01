package com.oj.judge;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;

import com.oj.common.Api;
import com.oj.user.Sessions;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.async.DeferredResult;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Profile("!distributed | judge")
@RestController
@Tag(name = "判题与提交")
@SecurityRequirement(name = "bearerAuth")
public class SubmissionProgressController {
    private static final int MAX_WAIT_MS = 3000;
    private final JudgeRepository submissions;
    private final Sessions sessions;
    private final SubmissionProgressHub progressHub;
    private final Semaphore slots = new Semaphore(256);
    private final Map<DeferredResult<ResponseEntity<Api.Result<ProgressView>>>, Long> waiters
            = new ConcurrentHashMap<>();

    public SubmissionProgressController(JudgeRepository submissions, Sessions sessions) {
        this(submissions, sessions, new SubmissionProgressHub());
    }

    @Autowired
    public SubmissionProgressController(JudgeRepository submissions, Sessions sessions,
                                        SubmissionProgressHub progressHub) {
        this.submissions = submissions;
        this.sessions = sessions;
        this.progressHub = progressHub;
    }

    @Operation(summary = "SSE 实时推送提交进度",
            description = "建立 Server-Sent Events 流，状态变化时实时推送 progress 事件，终态自动关闭。")
    @ApiResponse(responseCode = "200", description = "SSE 事件流（event: progress，data 为 ProgressView JSON）")
    @ApiResponse(responseCode = "401", description = "缺少有效令牌")
    @ApiResponse(responseCode = "404", description = "提交不存在或无权查看")
    @ApiResponse(responseCode = "429", description = "SSE 并发连接槽位已满")
    @GetMapping(value = "/api/judge/progress/{id}/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    SseEmitter stream(@RequestHeader(value = "Authorization", required = false) String auth,
                      @PathVariable String id) {
        long submitId = Api.id(id);
        var user = sessions.require(auth);
        var progress = submissions.progress(List.of(submitId)).stream().findFirst().orElseThrow(Api::notFound);
        if (progress.userId() != user.id() && !"admin".equals(user.role())) {
            throw Api.notFound();
        }
        SseEmitter emitter = progressHub.subscribe(submitId, progress.code());
        if (progress.code() != JudgeRepository.ProgressCode.RESULT_READY) {
            submissions.progress(List.of(submitId)).stream().findFirst()
                    .ifPresent(latest -> progressHub.publish(submitId, latest.code()));
        }
        return emitter;
    }

    @Operation(summary = "等待提交结果就绪",
            description = "返回轻量进度码。waitMs 为 0 时立即查询，最大 3000 毫秒。")
    @GetMapping("/api/judge/progress/{id}")
    DeferredResult<ResponseEntity<Api.Result<ProgressView>>> progress(
            @RequestHeader(value = "Authorization", required = false) String auth, @PathVariable String id,
            @RequestParam(defaultValue = "0") int waitMs) {
        if (waitMs < 0 || waitMs > MAX_WAIT_MS) {
            throw Api.badRequest();
        }
        long submitId = Api.id(id);
        var user = sessions.require(auth);
        var progress = submissions.progress(List.of(submitId)).stream().findFirst().orElseThrow(Api::notFound);
        if (progress.userId() != user.id() && !"admin".equals(user.role())) {
            throw Api.notFound();
        }
        var response = new DeferredResult<ResponseEntity<Api.Result<ProgressView>>>((long) waitMs);
        if (waitMs == 0 || progress.code() == JudgeRepository.ProgressCode.RESULT_READY) {
            response.setResult(view(progress));
            return response;
        }
        if (!slots.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        response.onCompletion(() -> remove(response));
        response.onTimeout(() -> {
            remove(response);
            try {
                response.setResult(view(submissions.progress(List.of(submitId)).stream().findFirst()
                        .orElseThrow(Api::notFound)));
            } catch (RuntimeException exception) {
                response.setErrorResult(exception);
            }
        });
        waiters.put(response, submitId);
        return response;
    }

    @Scheduled(fixedDelay = 100)
    void notifyReady() {
        Set<Long> ids = new HashSet<>(waiters.values());
        ids.addAll(progressHub.subscribedIds());
        if (ids.isEmpty()) {
            return;
        }
        Map<Long, JudgeRepository.Progress> snapshots = new HashMap<>();
        submissions.progress(ids).forEach(progress -> snapshots.put(progress.id(), progress));
        waiters.forEach((response, id) -> {
            var progress = snapshots.get(id);
            if (progress != null && progress.code() == JudgeRepository.ProgressCode.RESULT_READY) {
                response.setResult(view(progress));
            }
        });
        snapshots.forEach((id, progress) -> progressHub.publish(id, progress.code()));
    }

    private void remove(DeferredResult<ResponseEntity<Api.Result<ProgressView>>> response) {
        if (waiters.remove(response) != null) {
            slots.release();
        }
    }

    private static ResponseEntity<Api.Result<ProgressView>> view(JudgeRepository.Progress progress) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Api.ok(new ProgressView(Long.toString(progress.id()), progress.code())));
    }

    record ProgressView(String submitId, JudgeRepository.ProgressCode progressCode) {
    }
}
