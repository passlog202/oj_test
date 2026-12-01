package com.oj.judge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Set;

import com.oj.user.RedisSessions;
import com.oj.user.Sessions;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class SubmissionProgressHubTest {
    @Test
    void subscribeTracksActiveIdsAndUnregistersOnResultReady() {
        var hub = new SubmissionProgressHub();
        var emitter = hub.subscribe(42L, JudgeRepository.ProgressCode.QUEUED);
        assertNotNull(emitter);
        assertEquals(Set.of(42L), hub.subscribedIds());

        // Publishing the same state is a deduplicated no-op; subscription remains active.
        hub.publish(42L, JudgeRepository.ProgressCode.QUEUED);
        assertTrue(hub.subscribedIds().contains(42L));

        // Transitioning through intermediate state keeps subscription active.
        hub.publish(42L, JudgeRepository.ProgressCode.SANDBOX_ACCEPTED);
        assertTrue(hub.subscribedIds().contains(42L));

        // Terminal state completes emitter and unregisters submitId immediately.
        hub.publish(42L, JudgeRepository.ProgressCode.RESULT_READY);
        assertFalse(hub.subscribedIds().contains(42L));
    }

    @Test
    void subscribeWithImmediateTerminalStateUnregistersImmediately() {
        var hub = new SubmissionProgressHub();
        var emitter = hub.subscribe(99L, JudgeRepository.ProgressCode.RESULT_READY);
        assertNotNull(emitter);
        assertTrue(hub.subscribedIds().isEmpty());
    }

    @Test
    void streamControllerEnforcesOwnershipAndSubscribesProgressHub() {
        JudgeRepository repo = mock(JudgeRepository.class);
        Sessions sessions = mock(Sessions.class);
        var hub = new SubmissionProgressHub();
        var controller = new SubmissionProgressController(repo, sessions, hub);

        when(sessions.require("Bearer owner")).thenReturn(new RedisSessions.Identity(10L, "user"));
        when(sessions.require("Bearer other")).thenReturn(new RedisSessions.Identity(20L, "user"));
        when(sessions.require("Bearer admin")).thenReturn(new RedisSessions.Identity(1L, "admin"));
        when(repo.progress(List.of(77L))).thenReturn(
                List.of(new JudgeRepository.Progress(77L, 10L, JudgeRepository.ProgressCode.DISPATCHING)));

        var denied = assertThrows(ResponseStatusException.class, () -> controller.stream("Bearer other", "77"));
        assertEquals(HttpStatus.NOT_FOUND, denied.getStatusCode());
        assertTrue(hub.subscribedIds().isEmpty());

        assertNotNull(controller.stream("Bearer owner", "77"));
        assertTrue(hub.subscribedIds().contains(77L));

        assertNotNull(controller.stream("Bearer admin", "77"));
        hub.publish(77L, JudgeRepository.ProgressCode.RESULT_READY);
        assertTrue(hub.subscribedIds().isEmpty());
    }
}
