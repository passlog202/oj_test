package com.oj.judge;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import com.oj.common.Api;
import com.oj.question.QuestionPort;
import com.rabbitmq.client.Channel;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Declarables;
import org.springframework.amqp.core.DirectExchange;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@org.springframework.context.annotation.Profile("!distributed | judge")
@Component
@ConditionalOnProperty(name = "oj.worker.queue-mode", havingValue = "rabbit")
public class RabbitJudgeTransport {
    private static final Logger LOG = LoggerFactory.getLogger(RabbitJudgeTransport.class);
    private static final String EXCHANGE = "oj.direct";
    private static final String DLX = "oj.dlx";
    private static final String SUBMIT = "oj.judge.submit";
    private static final String FINISHED = "oj.judge.finished";
    private static final String SUBMIT_QUEUE = "oj.judge.queue";
    private static final String STAT_QUEUE = "oj.question.statistics";
    private static final int MAX_RELAY_BATCH = 20;
    private final RabbitTemplate rabbit;
    private final JudgeRepository repository;
    private final JudgeWorker worker;
    private final QuestionPort questions;
    private final ObjectMapper json;

    public RabbitJudgeTransport(RabbitTemplate rabbit, JudgeRepository repository, JudgeWorker worker,
                                QuestionPort questions, ObjectMapper json) {
        this.rabbit = rabbit;
        this.repository = repository;
        this.worker = worker;
        this.questions = questions;
        this.json = json;
    }

    public boolean brokerReachable() {
        try {
            return Boolean.TRUE.equals(rabbit.execute(Channel::isOpen));
        } catch (AmqpException exception) {
            return false;
        }
    }

    @Bean
    Declarables judgeTopology() {
        var exchange = new DirectExchange(EXCHANGE);
        var deadLetter = new DirectExchange(DLX);
        var submissions = QueueBuilder.durable(SUBMIT_QUEUE).deadLetterExchange(DLX).deadLetterRoutingKey(SUBMIT)
                .build();
        var statistics = QueueBuilder.durable(STAT_QUEUE).deadLetterExchange(DLX).deadLetterRoutingKey(FINISHED)
                .build();
        var submissionDlq = QueueBuilder.durable("oj.judge.dlq").build();
        var statisticDlq = QueueBuilder.durable("oj.question.statistics.dlq").build();
        return new Declarables(exchange, deadLetter, submissions, statistics, submissionDlq, statisticDlq,
                BindingBuilder.bind(submissions).to(exchange).with(SUBMIT),
                BindingBuilder.bind(statistics).to(exchange).with(FINISHED),
                BindingBuilder.bind(submissionDlq).to(deadLetter).with(SUBMIT),
                BindingBuilder.bind(statisticDlq).to(deadLetter).with(FINISHED));
    }

    @Scheduled(fixedDelay = 100)
    void relay() {
        for (int index = 0; index < MAX_RELAY_BATCH; index++) {
            var claimed = repository.claimForBroker();
            if (claimed.isEmpty()) {
                return;
            }
            var claim = claimed.get();
            var event = claim.event();
            boolean accepted = false;
            try {
                var confirmation = new CorrelationData(UUID.randomUUID().toString());
                var message = MessageBuilder.withBody(json.writeValueAsBytes(payload(event)))
                        .setContentType(MessageProperties.CONTENT_TYPE_JSON)
                        .setMessageId(Long.toString(event.id())).setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                        .build();
                rabbit.send(EXCHANGE, "JUDGE_SUBMIT".equals(event.eventType()) ? SUBMIT : FINISHED,
                        message, confirmation);
                accepted = confirmation.getFuture().get(5, TimeUnit.SECONDS).ack()
                        && confirmation.getReturned() == null;
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
                repository.confirmBroker(claim, false);
                return;
            } catch (AmqpException | ExecutionException | TimeoutException exception) {
                LOG.warn("Outbox publish deferred, eventId={}, type={}", event.id(),
                        exception.getClass().getSimpleName());
            }
            repository.confirmBroker(claim, accepted);
            if (!accepted) {
                return;
            }
        }
    }

    @RabbitListener(queues = SUBMIT_QUEUE)
    void consumeSubmission(Message message, Channel channel) throws IOException {
        consume(message, channel, "JUDGE_SUBMIT");
    }

    @RabbitListener(queues = STAT_QUEUE)
    void consumeStatistics(Message message, Channel channel) throws IOException {
        consume(message, channel, "JUDGE_FINISHED");
    }

    private void consume(Message message, Channel channel, String eventType) throws IOException {
        long delivery = message.getMessageProperties().getDeliveryTag();
        Incoming incoming;
        try {
            incoming = parse(message, eventType);
        } catch (RuntimeException exception) {
            channel.basicReject(delivery, false);
            return;
        }
        try {
            var event = repository.brokerEvent(incoming.eventId());
            if (event.isEmpty() || !matches(event.get(), incoming, eventType)) {
                channel.basicReject(delivery, false);
                return;
            }
            if ("JUDGE_SUBMIT".equals(eventType)) {
                repository.claimDelivered(incoming.submitId(), incoming.generation()).ifPresent(worker::execute);
            } else {
                questions.applyStatistics(incoming.submitId(), incoming.eventId(), incoming.questionId(),
                        incoming.accepted());
                repository.brokerStatisticsApplied(incoming.eventId());
            }
        } catch (RuntimeException exception) {
            LOG.warn("Delivery deferred, eventId={}, type={}", incoming.eventId(),
                    exception.getClass().getSimpleName());
            channel.basicNack(delivery, false, true);
            return;
        }
        channel.basicAck(delivery, false);
    }

    @Scheduled(fixedDelay = 10000)
    void reconcile() {
        var pending = repository.statisticsToReconcile();
        if (pending.isEmpty()) {
            return;
        }
        Set<String> applied;
        try {
            applied = Set.copyOf(questions.appliedIds(
                    pending.stream().map(JudgeRepository.StatisticsEvent::submitId).toList()));
        } catch (ResponseStatusException exception) {
            LOG.warn("Statistics lookup deferred, count={}, status={}", pending.size(), exception.getStatusCode());
            return;
        }
        for (var event : pending) {
            if (applied.contains(Long.toString(event.submitId()))) {
                repository.brokerStatisticsApplied(event.id());
            } else {
                repository.republishStatistics(event.id());
            }
        }
    }

    @Scheduled(fixedDelay = 15000)
    void recoverUnclaimedDeliveries() {
        try {
            Integer ready = rabbit.execute(channel -> channel.queueDeclarePassive(SUBMIT_QUEUE).getMessageCount());
            if (ready != null && ready == 0) {
                repository.recoverBrokerDispatches();
            }
        } catch (AmqpException exception) {
            LOG.warn("Unable to inspect submission queue for recovery");
        }
    }

    private Incoming parse(Message message, String type) {
        if (message.getBody().length > 4096) {
            throw Api.badRequest();
        }
        var body = json.readTree(message.getBody());
        if (body == null || !body.path("schemaVersion").isIntegralNumber()
                || body.path("schemaVersion").asInt() != 1 || !body.path("generation").isIntegralNumber()) {
            throw Api.badRequest();
        }
        int generation = body.path("generation").asInt();
        if (generation < 1 || generation > 3 || !body.path("eventId").isString()
                || !body.path("submitId").isString()) {
            throw Api.badRequest();
        }
        long id = Api.id(body.path("eventId").asText());
        long submit = Api.id(body.path("submitId").asText());
        if ("JUDGE_FINISHED".equals(type)) {
            if (!body.path("questionId").isString() || !body.path("accepted").isBoolean()) {
                throw Api.badRequest();
            }
            return new Incoming(id, submit, generation, Api.id(body.path("questionId").asText()),
                    body.path("accepted").asBoolean());
        }
        return new Incoming(id, submit, generation, 0, false);
    }

    private static boolean matches(JudgeRepository.BrokerEvent event, Incoming incoming, String type) {
        if (!type.equals(event.eventType()) || incoming.submitId() != event.submitId()
                || incoming.generation() != event.generation()) {
            return false;
        }
        return !"JUDGE_FINISHED".equals(type) || (incoming.questionId() == event.questionId()
                && incoming.accepted() == (event.verdict() == Verdict.ACCEPTED.value()));
    }

    private static Map<String, Object> payload(JudgeRepository.BrokerEvent event) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("schemaVersion", 1);
        data.put("eventId", Long.toString(event.id()));
        data.put("submitId", Long.toString(event.submitId()));
        data.put("generation", event.generation());
        if ("JUDGE_FINISHED".equals(event.eventType())) {
            data.put("questionId", Long.toString(event.questionId()));
            data.put("accepted", event.verdict() == Verdict.ACCEPTED.value());
        }
        return data;
    }

    private record Incoming(long eventId, long submitId, int generation, long questionId, boolean accepted) {
    }
}
