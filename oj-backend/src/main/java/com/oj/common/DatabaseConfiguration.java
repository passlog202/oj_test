package com.oj.common;

import java.util.Locale;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;

@Configuration
public class DatabaseConfiguration {
    @Bean
    @Profile("!distributed | user")
    Db userDb(Environment env) {
        return create(env, "user");
    }

    @Bean
    @Profile("!distributed | question")
    Db questionDb(Environment env) {
        return create(env, "question");
    }

    @Bean
    @Profile("!distributed | judge")
    Db judgeDb(Environment env) {
        return create(env, "judge");
    }

    private Db create(Environment env, String owner) {
        String schema = "oj_" + owner;
        String variable = "OJ_" + owner.toUpperCase(Locale.ROOT) + "_APP_PASSWORD";
        int poolSize = env.getProperty("oj.database.pool-size", Integer.class, 24);
        long connectionTimeoutMs = env.getProperty("oj.database.connection-timeout-ms", Long.class, 2000L);
        return new Db(schema, env.getRequiredProperty("oj.database.jdbc-prefix"),
                env.getRequiredProperty("oj.database.jdbc-options"), schema + "_app",
                env.getRequiredProperty(variable), poolSize, connectionTimeoutMs);
    }
}
