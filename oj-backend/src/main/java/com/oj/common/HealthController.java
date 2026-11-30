package com.oj.common;

import java.util.Map;
import java.util.Optional;

import com.oj.judge.RabbitJudgeTransport;
import com.oj.judge.SandboxClient;
import org.springframework.boot.availability.ApplicationAvailability;
import org.springframework.boot.availability.LivenessState;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.core.env.Environment;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/actuator/health")
class HealthController {
    private final ApplicationAvailability availability;
    private final Map<String, Db> databases;
    private final RedisConnectionFactory redis;
    private final Optional<SandboxClient> sandbox;
    private final Optional<RabbitJudgeTransport> rabbit;
    private final boolean requiresRedis;

    HealthController(ApplicationAvailability availability, Map<String, Db> databases, RedisConnectionFactory redis,
                     Optional<SandboxClient> sandbox, Optional<RabbitJudgeTransport> rabbit, Environment env) {
        this.availability = availability;
        this.databases = databases;
        this.redis = redis;
        this.sandbox = sandbox;
        this.rabbit = rabbit;
        requiresRedis = env.matchesProfiles("distributed & (user | gateway)");
    }

    @GetMapping({"", "/readiness"})
    ResponseEntity<Health> readiness() {
        return result(acceptingTraffic()
                && databases.values().stream().allMatch(Db::reachable)
                && (!requiresRedis || redisReachable())
                && sandbox.map(SandboxClient::configured).orElse(true));
    }

    @GetMapping("/liveness")
    ResponseEntity<Health> liveness() {
        return result(availability.getLivenessState() == LivenessState.CORRECT);
    }

    @GetMapping("/worker")
    ResponseEntity<Health> worker() {
        Db judge = databases.get("judgeDb");
        if (judge == null) {
            throw Api.notFound();
        }
        return result(acceptingTraffic() && judge.reachable()
                && sandbox.filter(SandboxClient::configured).isPresent()
                && rabbit.map(RabbitJudgeTransport::brokerReachable).orElse(true));
    }

    private boolean acceptingTraffic() {
        return availability.getReadinessState() == ReadinessState.ACCEPTING_TRAFFIC;
    }

    private boolean redisReachable() {
        try (var connection = redis.getConnection()) {
            return "PONG".equals(connection.ping());
        } catch (DataAccessException exception) {
            return false;
        }
    }

    private static ResponseEntity<Health> result(boolean healthy) {
        return ResponseEntity.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE)
                .cacheControl(CacheControl.noStore()).body(new Health(healthy ? "UP" : "DOWN"));
    }

    record Health(String status) {
    }
}
