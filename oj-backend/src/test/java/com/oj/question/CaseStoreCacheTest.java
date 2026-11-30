package com.oj.question;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Instant;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class CaseStoreCacheTest {
    @TempDir
    Path tempDir;

    @Test
    void servesCachedCaseAndDetectsSubsequentDiskCorruption() throws IOException {
        CaseStore store = new CaseStore(tempDir.toString());
        String digest = store.put("1 2\n");

        assertEquals("1 2\n", store.get(digest));
        assertEquals("1 2\n", store.get(digest));

        Path stored = tempDir.resolve(digest);
        Files.writeString(stored, "tampered\n", StandardCharsets.UTF_8);
        Files.setLastModifiedTime(stored, FileTime.from(Instant.now().plusSeconds(5)));

        var failure = assertThrows(ResponseStatusException.class, () -> store.get(digest));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, failure.getStatusCode());
    }
}
