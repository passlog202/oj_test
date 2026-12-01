package com.oj.judge;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicReference;

import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Profile("!distributed | judge")
@Component
public class SubmissionProgressHub {
    private static final long STREAM_TIMEOUT_MS = 35_000L;
    private static final int MAX_STREAM_SLOTS = 2048;
    private final Semaphore slots = new Semaphore(MAX_STREAM_SLOTS);
    private final Map<Long, List<Subscription>> subscribers = new ConcurrentHashMap<>();

    SseEmitter subscribe(long submitId, JudgeRepository.ProgressCode initial) {
        if (!slots.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        SseEmitter emitter = new SseEmitter(STREAM_TIMEOUT_MS);
        var sub = new Subscription(submitId, emitter, new AtomicReference<>(null));
        var list = subscribers.computeIfAbsent(submitId, ignored -> new CopyOnWriteArrayList<>());
        list.add(sub);
        Runnable cleanup = () -> unregister(sub);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            cleanup.run();
            emitter.complete();
        });
        emitter.onError(ignored -> cleanup.run());
        deliver(sub, initial);
        return emitter;
    }

    void publish(long submitId, JudgeRepository.ProgressCode code) {
        List<Subscription> list = subscribers.get(submitId);
        if (list == null || list.isEmpty()) {
            return;
        }
        for (Subscription sub : list) {
            deliver(sub, code);
        }
    }

    Set<Long> subscribedIds() {
        return Set.copyOf(subscribers.keySet());
    }

    private void deliver(Subscription sub, JudgeRepository.ProgressCode code) {
        JudgeRepository.ProgressCode previous = sub.lastSent().getAndSet(code);
        if (previous == code) {
            return;
        }
        try {
            var payload = new SubmissionProgressController.ProgressView(Long.toString(sub.submitId()), code);
            sub.emitter().send(SseEmitter.event().name("progress").data(payload, MediaType.APPLICATION_JSON));
            if (code == JudgeRepository.ProgressCode.RESULT_READY) {
                unregister(sub);
                sub.emitter().complete();
            }
        } catch (IOException | IllegalStateException exception) {
            unregister(sub);
        }
    }

    private void unregister(Subscription sub) {
        List<Subscription> list = subscribers.get(sub.submitId());
        if (list != null && list.remove(sub)) {
            slots.release();
            if (list.isEmpty()) {
                subscribers.remove(sub.submitId(), list);
            }
        }
    }

    private record Subscription(long submitId, SseEmitter emitter,
                                AtomicReference<JudgeRepository.ProgressCode> lastSent) {
    }
}
