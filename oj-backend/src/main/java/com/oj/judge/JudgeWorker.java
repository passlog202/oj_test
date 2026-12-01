package com.oj.judge;

import java.util.Optional;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import com.oj.question.QuestionPort;
import com.oj.question.QuestionService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@org.springframework.context.annotation.Profile("!distributed | judge")
@Component
public class JudgeWorker implements AutoCloseable {
    private static final Logger LOG = LoggerFactory.getLogger(JudgeWorker.class);
    private static final long READY_WARNING_SECONDS = 30;
    private static final int MAX_STAT_BATCHES_PER_TICK = 10;
    private final JudgeRepository submissions;
    private final QuestionPort questions;
    private final SandboxClient sandbox;
    private final boolean databaseMode;
    private final Semaphore permits;
    private final ExecutorService executor;
    private volatile SubmissionProgressHub progressHub;
    private volatile ContestService contestService;
    private volatile boolean closing;

    public JudgeWorker(JudgeRepository submissions, QuestionPort questions, SandboxClient sandbox,
                       String queueMode) {
        this(submissions, questions, sandbox, queueMode, 0);
    }

    @Autowired
    public JudgeWorker(JudgeRepository submissions, QuestionPort questions, SandboxClient sandbox,
                       @Value("${oj.worker.queue-mode}") String queueMode,
                       @Value("${oj.worker.concurrency:0}") int concurrency) {
        if (!"database".equals(queueMode) && !"rabbit".equals(queueMode)) {
            throw new IllegalArgumentException("Unknown judge queue mode");
        }
        this.submissions = submissions;
        this.questions = questions;
        this.sandbox = sandbox;
        databaseMode = "database".equals(queueMode);
        int workers = concurrency > 0 ? concurrency
                : Math.min(4, Math.max(2, Runtime.getRuntime().availableProcessors()));
        permits = new Semaphore(workers);
        AtomicInteger sequence = new AtomicInteger();
        executor = Executors.newFixedThreadPool(workers, runnable -> {
            Thread thread = new Thread(runnable, "judge-worker-" + sequence.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        });
    }

    @Autowired(required = false)
    void setContestService(ContestService contestService) {
        this.contestService = contestService;
    }

    @Scheduled(fixedDelayString = "${oj.worker.delay-ms:50}")
    void executeNext() {
        if (!databaseMode || closing) {
            return;
        }
        while (!closing && permits.tryAcquire()) {
            Optional<JudgeRepository.Job> claimed;
            try {
                claimed = submissions.claim();
            } catch (RuntimeException exception) {
                permits.release();
                throw exception;
            }
            if (claimed.isEmpty()) {
                permits.release();
                return;
            }
            JudgeRepository.Job initial = claimed.get();
            try {
                executor.execute(() -> drain(initial));
            } catch (RuntimeException exception) {
                permits.release();
                retryFailure(initial, false);
            }
        }
    }

    private void drain(JudgeRepository.Job initial) {
        try {
            JudgeRepository.Job current = initial;
            while (true) {
                boolean saturated = !runJob(current);
                if (closing || saturated) {
                    return;
                }
                Optional<JudgeRepository.Job> next = submissions.claim();
                if (next.isEmpty()) {
                    return;
                }
                current = next.get();
            }
        } catch (RuntimeException exception) {
            LOG.error("Judge worker loop failed, type={}", exception.getClass().getSimpleName());
        } finally {
            permits.release();
        }
    }

    @Autowired(required = false)
    void setProgressHub(SubmissionProgressHub progressHub) {
        this.progressHub = progressHub;
    }

    private void publishProgress(long submitId, JudgeRepository.ProgressCode code) {
        SubmissionProgressHub hub = progressHub;
        if (hub != null) {
            hub.publish(submitId, code);
        }
    }

    void execute(JudgeRepository.Job job) {
        runJob(job);
    }

    private boolean runJob(JudgeRepository.Job job) {
        long started = System.nanoTime();
        QuestionService.ExecutionSpec cases;
        try {
            cases = questions.executionSpec(job.questionId(), job.questionRevisionId());
        } catch (ResponseStatusException exception) {
            if (exception.getStatusCode().value() == 404) {
                submissions.finish(job, Judgement.system("REVISION_UNAVAILABLE"));
                publishProgress(job.id(), JudgeRepository.ProgressCode.RESULT_READY);
            } else {
                retryFailure(job, false);
            }
            return true;
        }
        long loaded = System.nanoTime();
        var outcome = sandbox.run(job, cases, () -> markSandboxAccepted(job));
        long returned = System.nanoTime();
        return switch (outcome) {
            case SandboxClient.Result result -> {
                submissions.finish(job, result.judgement());
                if (contestService != null) {
                    contestService.evictAllBoards();
                }
                publishProgress(job.id(), JudgeRepository.ProgressCode.RESULT_READY);
                LOG.info("judge_timing submitId={} generation={} loadCasesMs={} sandboxMs={} finishMs={}",
                        job.id(), job.generation(), TimeUnit.NANOSECONDS.toMillis(loaded - started),
                        TimeUnit.NANOSECONDS.toMillis(returned - loaded),
                        TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - returned));
                yield true;
            }
            case SandboxClient.Capacity capacity -> {
                submissions.retry(job, capacity.delaySeconds(), true, false);
                yield false;
            }
            case SandboxClient.Retry ignored -> {
                retryFailure(job, false);
                yield true;
            }
        };
    }

    private void markSandboxAccepted(JudgeRepository.Job job) {
        try {
            submissions.markSandboxAccepted(job);
            publishProgress(job.id(), JudgeRepository.ProgressCode.SANDBOX_ACCEPTED);
        } catch (DataAccessException exception) {
            LOG.warn("sandbox_acceptance_write_failed submitId={} generation={} type={}", job.id(), job.generation(),
                    exception.getClass().getSimpleName());
        }
    }

    @Scheduled(fixedDelay = 5000)
    void recover() {
        submissions.expireQueues();
        submissions.expiredLeases().forEach(job -> retryFailure(job, true));
    }

    @Scheduled(fixedDelay = 30000)
    void warnOnQueueDelay() {
        long oldestReadySeconds = submissions.oldestReadySeconds();
        if (oldestReadySeconds >= READY_WARNING_SECONDS) {
            LOG.warn("Judge queue delay exceeded warning threshold, oldestReadySeconds={}", oldestReadySeconds);
        }
    }

    @Scheduled(fixedDelay = 500)
    void applyStatistics() {
        if (!databaseMode) {
            return;
        }
        for (int batch = 0; batch < MAX_STAT_BATCHES_PER_TICK && !closing; batch++) {
            var events = submissions.pendingStats();
            if (events.isEmpty()) {
                return;
            }
            boolean deferred = false;
            for (var event : events) {
                try {
                    questions.applyStatistics(event.submitId(), event.id(), event.questionId(),
                            event.status() == Verdict.ACCEPTED.value());
                    submissions.statApplied(event.id());
                } catch (RuntimeException exception) {
                    deferred = true;
                    LOG.warn("Statistics delivery deferred, submitId={}, eventId={}, type={}",
                            event.submitId(), event.id(), exception.getClass().getSimpleName());
                    submissions.deferStat(event.id());
                }
            }
            if (events.size() < 20 || deferred) {
                return;
            }
        }
    }

    @Override
    public void close() {
        closing = true;
        executor.shutdown();
        try {
            if (!executor.awaitTermination(5, TimeUnit.SECONDS)) {
                executor.shutdownNow();
            }
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            executor.shutdownNow();
        }
    }

    private void retryFailure(JudgeRepository.Job job, boolean expired) {
        int delay = job.generation() == 1 ? 5 : 30;
        submissions.retry(job, delay, false, expired);
    }
}
