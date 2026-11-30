package com.oj.judge;

import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;

import com.oj.common.Api;
import com.oj.common.Digests;
import com.oj.question.QuestionPort;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Profile("!distributed | judge")
@Service
public class SubmitCodeService {
    static final String IDEMPOTENCY_KEY_PATTERN = "^[A-Za-z0-9._-]{1,64}$";
    private static final int MAX_SOURCE_BYTES = 65536;
    private static final long READY_REJECTION_SECONDS = 60;
    private final JudgeRepository submissions;
    private final QuestionPort questions;
    private final SandboxClient sandbox;

    public SubmitCodeService(JudgeRepository submissions, QuestionPort questions, SandboxClient sandbox) {
        this.submissions = submissions;
        this.questions = questions;
        this.sandbox = sandbox;
    }

    public ResponseEntity<Api.Result<Map<String, String>>> submit(long user, String key, SubmitCodeRequest request,
                                                                  Long contestId) {
        if (!key.matches(IDEMPOTENCY_KEY_PATTERN) || request.language() == null
                || !request.language().matches("[a-z][a-z0-9]{0,7}")
                || request.code() == null || request.code().isBlank()) {
            throw Api.badRequest();
        }
        long question = Api.id(request.questionId());
        byte[] requestKey = key.getBytes(StandardCharsets.US_ASCII);
        byte[] hash = hash(request, contestId);
        var existing = submissions.existing(user, requestKey);
        if (existing.isPresent()) {
            return replay(existing.get(), hash);
        }
        if (!sandbox.configured() || submissions.outstanding() >= JudgeRepository.OUTSTANDING_LIMIT
                || submissions.oldestReadySeconds() >= READY_REJECTION_SECONDS) {
            return submissions.existing(user, requestKey).map(value -> replay(value, hash))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE));
        }
        try {
            long revision = contestId == null ? questions.publishedRevision(question) : 0;
            var submission = new JudgeRepository.NewSubmission(user, question, revision, request.language(),
                    request.code(), requestKey, hash, contestId);
            long id = submissions.insert(submission, digest -> sandbox.accepts(request.language(), digest));
            return accepted(id);
        } catch (JudgeRepository.LanguageUnavailable exception) {
            return submissions.existing(user, requestKey).map(value -> replay(value, hash))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "LANGUAGE_UNAVAILABLE"));
        } catch (DuplicateKeyException | ResponseStatusException exception) {
            return replay(submissions.existing(user, requestKey).orElseThrow(() -> exception), hash);
        }
    }

    private static byte[] hash(SubmitCodeRequest request, Long contestId) {
        var digest = Digests.sha256();
        var fields = new byte[][] {
            Api.utf8(request.questionId(), 19),
            Api.utf8(request.language(), 8),
            Api.utf8(request.code(), MAX_SOURCE_BYTES)
        };
        for (byte[] field : fields) {
            digest.update(ByteBuffer.allocate(Integer.BYTES).putInt(field.length).array());
            digest.update(field);
        }
        // Preserve hashes for practice submissions created before contests were introduced.
        if (contestId != null) {
            digest.update(ByteBuffer.allocate(Long.BYTES).putLong(contestId).array());
        }
        return digest.digest();
    }

    private static ResponseEntity<Api.Result<Map<String, String>>> replay(JudgeRepository.Idempotent existing,
                                                                          byte[] hash) {
        if (!MessageDigest.isEqual(existing.requestHash(), hash)) {
            throw Api.conflict("IDEMPOTENCY_KEY_REUSED");
        }
        return accepted(existing.id());
    }

    private static ResponseEntity<Api.Result<Map<String, String>>> accepted(long id) {
        return ResponseEntity.accepted().location(URI.create("/api/judge/status/" + id))
                .body(Api.ok(Map.of("submitId", Long.toString(id))));
    }
}
