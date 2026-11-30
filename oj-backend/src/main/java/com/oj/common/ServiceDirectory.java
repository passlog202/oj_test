package com.oj.common;

import jakarta.annotation.PreDestroy;
import java.net.URI;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

import com.alibaba.nacos.api.exception.NacosException;
import com.alibaba.nacos.api.naming.NamingFactory;
import com.alibaba.nacos.api.naming.NamingService;
import com.alibaba.nacos.api.naming.pojo.Instance;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Profile;
import org.springframework.context.event.EventListener;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
@Profile("distributed")
public class ServiceDirectory {
    private static final Logger LOG = LoggerFactory.getLogger(ServiceDirectory.class);
    private static final List<String> ROLES = List.of("user", "question", "judge", "gateway");
    private final Map<String, List<String>> addresses = new ConcurrentHashMap<>();
    private final NamingService naming;
    private final String role;
    private final String advertisedIp;
    private final int port;
    private final String group;
    private final List<String> upstreams;
    private volatile boolean ready;

    public ServiceDirectory(Environment env) throws NacosException {
        var roles = ROLES.stream().filter(env::matchesProfiles).toList();
        if (roles.size() != 1) {
            throw new IllegalArgumentException("Distributed deployment requires exactly one application role");
        }
        role = roles.getFirst();
        upstreams = switch (role) {
            case "gateway" -> List.of("user", "question", "judge");
            case "judge" -> List.of("question");
            default -> List.of();
        };
        port = env.getRequiredProperty("server.port", Integer.class);
        group = env.getProperty("OJ_NACOS_GROUP", "OJ");
        String server = env.getProperty("OJ_NACOS_ADDRESS", "");
        if (server.isBlank()) {
            advertisedIp = "";
            naming = null;
            for (String service : upstreams) {
                String origin = env.getRequiredProperty("OJ_" + service.toUpperCase(Locale.ROOT) + "_URL");
                addresses.put(service, List.of(validateOrigin(origin)));
            }
        } else {
            advertisedIp = env.getRequiredProperty("OJ_ADVERTISE_IP");
            Properties properties = new Properties();
            properties.setProperty("serverAddr", server);
            properties.setProperty("namespace", env.getRequiredProperty("OJ_NACOS_NAMESPACE"));
            properties.setProperty("username", env.getRequiredProperty("OJ_NACOS_USERNAME"));
            properties.setProperty("password", env.getRequiredProperty("OJ_NACOS_PASSWORD"));
            naming = NamingFactory.createNamingService(properties);
        }
    }

    @EventListener(ApplicationReadyEvent.class)
    void register() throws NacosException {
        if (naming != null) {
            naming.registerInstance(serviceName(role), group, advertisedIp, port);
            ready = true;
            update();
        }
    }

    @PreDestroy
    void deregister() throws NacosException {
        if (naming != null) {
            try {
                if (ready) {
                    naming.deregisterInstance(serviceName(role), group, advertisedIp, port);
                }
            } finally {
                naming.shutDown();
            }
        }
    }

    @Scheduled(fixedDelay = 2000)
    void update() {
        if (!ready) {
            return;
        }
        for (String service : upstreams) {
            try {
                List<String> live = naming.selectInstances(serviceName(service), group, true).stream()
                        .map(ServiceDirectory::origin).toList();
                addresses.put(service, live);
            } catch (NacosException | IllegalArgumentException exception) {
                addresses.remove(service);
                LOG.warn("Unable to resolve service {}", service);
            }
        }
    }

    public String get(String service) {
        var origins = addresses.get(service);
        if (origins == null || origins.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        return origins.get(ThreadLocalRandom.current().nextInt(origins.size()));
    }

    private static String origin(Instance instance) {
        String host = instance.getIp();
        if (host.indexOf(':') >= 0) {
            host = "[" + host + "]";
        }
        return validateOrigin("http://" + host + ":" + instance.getPort());
    }

    private static String validateOrigin(String origin) {
        var uri = URI.create(origin);
        if (uri.getHost() == null || uri.getUserInfo() != null || !uri.getPath().isEmpty()
                || uri.getQuery() != null || uri.getFragment() != null
                || (!"http".equals(uri.getScheme()) && !"https".equals(uri.getScheme()))) {
            throw new IllegalArgumentException("Invalid service origin");
        }
        return origin;
    }

    private static String serviceName(String role) {
        return "oj-" + role + "-service";
    }
}
