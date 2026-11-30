package com.oj.question;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileTime;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import com.oj.common.Api;
import com.oj.common.Digests;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@org.springframework.context.annotation.Profile("!distributed | question")
@Component
public class CaseStore {
    private static final int MAX_CACHE_ENTRIES = 512;
    private static final int MAX_CACHED_CASE_BYTES = 16384;
    private final Path directory;
    private final Map<String, CachedCase> cache = new ConcurrentHashMap<>();

    public CaseStore(@Value("${oj.cases-directory}") String directory) {
        this.directory = Path.of(directory).toAbsolutePath().normalize();
    }

    String put(String text) {
        byte[] bytes = Api.utf8(text, 65536);
        String digest = Digests.fingerprint(bytes);
        Path target = directory.resolve(digest);
        try {
            Files.createDirectories(directory);
            if (!Files.exists(target)) {
                Path temp = Files.createTempFile(directory, "case-", ".tmp");
                try {
                    Files.write(temp, bytes);
                    try {
                        Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE);
                    } catch (FileAlreadyExistsException ignored) {
                        // A concurrent upload published identical content under the same digest.
                    }
                } finally {
                    Files.deleteIfExists(temp);
                }
            }
            return digest;
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    String get(String digest) {
        if (digest == null || !digest.matches("[0-9a-f]{64}")) {
            throw new IllegalStateException("Invalid stored case reference");
        }
        try {
            Path target = directory.resolve(digest);
            BasicFileAttributes attributes = Files.readAttributes(target, BasicFileAttributes.class);
            long size = attributes.size();
            if (!attributes.isRegularFile() || size > 65536) {
                throw new IOException("Stored case exceeds limit");
            }
            FileTime modified = attributes.lastModifiedTime();
            CachedCase cached = cache.get(digest);
            if (cached != null && cached.size() == size && cached.modified().equals(modified)) {
                return cached.content();
            }
            byte[] bytes = Files.readAllBytes(target);
            if (bytes.length > 65536 || !Digests.fingerprint(bytes).equals(digest)) {
                cache.remove(digest);
                throw new IOException("Stored case checksum mismatch");
            }
            String content = new String(bytes, StandardCharsets.UTF_8);
            if (bytes.length <= MAX_CACHED_CASE_BYTES) {
                if (cache.size() >= MAX_CACHE_ENTRIES) {
                    cache.clear();
                }
                cache.put(digest, new CachedCase(size, modified, content));
            }
            return content;
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    private record CachedCase(long size, FileTime modified, String content) {
    }
}
