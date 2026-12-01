package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Queue;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import com.oj.question.QuestionPort;
import com.oj.question.QuestionService;
import org.junit.jupiter.api.Test;

class JudgeWorkerConcurrencyTest {
    @Test
    void drainsBacklogAcrossConcurrentWorkersWithoutWaitingForNextSchedule() throws InterruptedException {
        JudgeRepository submissions = mock(JudgeRepository.class);
        QuestionPort questions = mock(QuestionPort.class);
        SandboxClient sandbox = mock(SandboxClient.class);
        Queue<JudgeRepository.Job> queue = new ConcurrentLinkedQueue<>();
        for (long id = 1; id <= 6; id++) {
            queue.add(new JudgeRepository.Job(id, 2L, 3L, 1, "print(1)", "python", "sha256:abc", new byte[16]));
        }
        when(submissions.claim()).thenAnswer(invocation -> Optional.ofNullable(queue.poll()));
        when(questions.executionSpec(anyLong(), anyLong())).thenReturn(
                new QuestionService.ExecutionSpec(1000, 65536, List.of(new QuestionService.CaseText("1", "1"))));
        AtomicInteger active = new AtomicInteger();
        AtomicInteger peak = new AtomicInteger();
        CountDownLatch startedThree = new CountDownLatch(3);
        CountDownLatch releaseFirstWave = new CountDownLatch(1);
        CountDownLatch finishedAll = new CountDownLatch(6);
        when(sandbox.run(any(), any(), any())).thenAnswer(invocation -> {
            int running = active.incrementAndGet();
            peak.accumulateAndGet(running, Math::max);
            startedThree.countDown();
            try {
                releaseFirstWave.await(2, TimeUnit.SECONDS);
                return new SandboxClient.Result(Judgement.result(Verdict.ACCEPTED, 1, 1, 5L, 1024L));
            } finally {
                active.decrementAndGet();
                finishedAll.countDown();
            }
        });

        try (var worker = new JudgeWorker(submissions, questions, sandbox, "database", 3)) {
            worker.executeNext();
            assertTrue(startedThree.await(2, TimeUnit.SECONDS));
            assertEquals(3, peak.get());
            releaseFirstWave.countDown();
            assertTrue(finishedAll.await(2, TimeUnit.SECONDS));
        }

        verify(submissions, times(6)).finish(any(), any());
    }

    @Test
    void drainsMultipleFullStatisticsBatchesInSingleTick() {
        JudgeRepository submissions = mock(JudgeRepository.class);
        QuestionPort questions = mock(QuestionPort.class);
        SandboxClient sandbox = mock(SandboxClient.class);
        List<JudgeRepository.StatisticsEvent> first = new ArrayList<>();
        for (long id = 1; id <= 20; id++) {
            first.add(new JudgeRepository.StatisticsEvent(id, 100 + id, 2L, Verdict.ACCEPTED.value()));
        }
        List<JudgeRepository.StatisticsEvent> second = List.of(
                new JudgeRepository.StatisticsEvent(21L, 121L, 2L, Verdict.WRONG_ANSWER.value()));
        when(submissions.pendingStats()).thenReturn(first, second, List.of());

        try (var worker = new JudgeWorker(submissions, questions, sandbox, "database", 2)) {
            worker.applyStatistics();
        }

        verify(submissions, times(21)).statApplied(anyLong());
    }
}
