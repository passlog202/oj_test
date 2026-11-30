package com.oj.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import java.util.Optional;

import com.oj.judge.RabbitJudgeTransport;
import com.oj.judge.SandboxClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.availability.ApplicationAvailability;
import org.springframework.boot.availability.LivenessState;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.http.HttpStatus;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.ObjectMapper;

class HealthControllerTest {
    private final ApplicationAvailability availability = mock(ApplicationAvailability.class);
    private final RedisConnectionFactory redis = mock(RedisConnectionFactory.class);
    private final Db db = mock(Db.class);
    private final SandboxClient sandbox = mock(SandboxClient.class);

    @BeforeEach
    void readyApplication() {
        when(availability.getReadinessState()).thenReturn(ReadinessState.ACCEPTING_TRAFFIC);
        when(availability.getLivenessState()).thenReturn(LivenessState.CORRECT);
        when(sandbox.configured()).thenReturn(true);
        when(db.reachable()).thenReturn(true);
    }

    @Test
    void brokerOutageOnlyMakesJudgeWorkerUnready() {
        var rabbit = mock(RabbitJudgeTransport.class);
        var health = judge(Optional.of(rabbit));

        assertEquals(HttpStatus.OK, health.readiness().getStatusCode());
        verifyNoInteractions(rabbit);
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, health.worker().getStatusCode());
        assertEquals(HttpStatus.OK, health.liveness().getStatusCode());

        when(rabbit.brokerReachable()).thenReturn(true);
        assertEquals(HttpStatus.OK, health.worker().getStatusCode());
    }

    @Test
    void mysqlOutageMakesBothJudgeRolesUnready() {
        var health = judge(Optional.empty());
        assertEquals(HttpStatus.OK, health.worker().getStatusCode());

        when(db.reachable()).thenReturn(false);

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, health.readiness().getStatusCode());
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, health.worker().getStatusCode());
        assertEquals(HttpStatus.OK, health.liveness().getStatusCode());
    }

    @Test
    void gatewayRequiresRedisWithoutCheckingMysql() {
        var env = new MockEnvironment();
        env.setActiveProfiles("distributed", "gateway");
        var connection = mock(RedisConnection.class);
        when(redis.getConnection()).thenReturn(connection);
        var health = new HealthController(availability, Map.of(), redis, Optional.empty(), Optional.empty(), env);

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, health.readiness().getStatusCode());
        when(connection.ping()).thenReturn("PONG");
        assertEquals(HttpStatus.OK, health.readiness().getStatusCode());
    }

    @Test
    void probeIsReachableOnLoopbackWithoutGatewayCredentials() throws Exception {
        var env = new MockEnvironment().withProperty("OJ_GATEWAY_TOKEN", "x".repeat(32));
        env.setActiveProfiles("distributed", "judge");
        var mvc = MockMvcBuilders.standaloneSetup(judge(Optional.empty()))
                .addFilters(new RequestBoundary(new ObjectMapper(), env)).build();
        String path = "/actuator/health/readiness";

        mvc.perform(get(path)).andExpect(status().isOk());
        mvc.perform(get(path).with(request -> {
            request.setRemoteAddr("192.0.2.1");
            return request;
        })).andExpect(status().isNotFound());
    }

    private HealthController judge(Optional<RabbitJudgeTransport> rabbit) {
        var env = new MockEnvironment();
        env.setActiveProfiles("distributed", "judge");
        return new HealthController(availability, Map.of("judgeDb", db), redis, Optional.of(sandbox), rabbit, env);
    }
}
