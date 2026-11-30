package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.net.URI;
import java.util.Optional;

import com.oj.question.QuestionPort;
import com.oj.user.RedisSessions;
import com.oj.user.Sessions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class SubmissionBackpressureTest {
    private final JudgeRepository submissions = mock(JudgeRepository.class);
    private final QuestionPort questions = mock(QuestionPort.class);
    private final JudgeController controller = controller();
    private final SubmitCodeRequest request =
            new SubmitCodeRequest("2", "java", "class Main {}");

    @BeforeEach
    void prepareSubmission() {
        when(questions.publishedRevision(2L)).thenReturn(3L);
        when(submissions.insert(any(), any())).thenReturn(4L);
    }

    @Test
    void acceptsBelowBothLimits() {
        when(submissions.outstanding()).thenReturn(999L);
        when(submissions.oldestReadySeconds()).thenReturn(59L);

        assertEquals(HttpStatus.ACCEPTED, controller.submit("token", "key", request).getStatusCode());
    }

    @ParameterizedTest
    @CsvSource({"999, 60", "1000, 0"})
    void rejectsNewSubmissionAtEitherLimit(long outstanding, long readySeconds) {
        when(submissions.outstanding()).thenReturn(outstanding);
        when(submissions.oldestReadySeconds()).thenReturn(readySeconds);

        var failure = assertThrows(ResponseStatusException.class, () -> controller.submit("token", "key", request));

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, failure.getStatusCode());
        verifyNoInteractions(questions);
    }

    @Test
    void replaysSubmissionCommittedBetweenTheInitialLookupAndBackpressureCheck() {
        when(submissions.insert(any(), any())).thenAnswer(invocation -> {
            JudgeRepository.NewSubmission submitted = invocation.getArgument(0);
            var previous = new JudgeRepository.Idempotent(4L, submitted.hash());
            when(submissions.existing(eq(1L), any())).thenReturn(Optional.empty()).thenReturn(Optional.of(previous));
            return 4L;
        });
        var original = controller.submit("token", "key", request);
        when(submissions.oldestReadySeconds()).thenReturn(60L);

        var replay = controller.submit("token", "key", request);

        assertEquals(HttpStatus.ACCEPTED, replay.getStatusCode());
        assertEquals(URI.create("/api/judge/status/4"), original.getHeaders().getLocation());
        assertEquals(original.getHeaders().getLocation(), replay.getHeaders().getLocation());
    }

    private JudgeController controller() {
        Sessions sessions = mock(Sessions.class);
        SandboxClient sandbox = mock(SandboxClient.class);
        when(sessions.require("token")).thenReturn(new RedisSessions.Identity(1L, "user"));
        when(sandbox.configured()).thenReturn(true);
        var service = new SubmitCodeService(submissions, questions, sandbox);
        return new JudgeController(submissions, sessions, service, sandbox);
    }
}
