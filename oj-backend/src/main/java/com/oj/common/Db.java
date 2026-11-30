package com.oj.common;

import java.sql.SQLException;
import java.time.Duration;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

public final class Db implements AutoCloseable {
    private static final int DEFAULT_POOL_SIZE = 24;
    private final HikariDataSource dataSource;
    private final JdbcClient sql;
    private final TransactionTemplate transactions;

    public Db(String schema, String jdbcPrefix, String jdbcOptions, String user, String password) {
        this(schema, jdbcPrefix, jdbcOptions, user, password, DEFAULT_POOL_SIZE);
    }

    public Db(String schema, String jdbcPrefix, String jdbcOptions, String user, String password, int maxPoolSize) {
        int poolSize = Math.max(4, maxPoolSize);
        var config = new HikariConfig();
        config.setPoolName(schema);
        config.setJdbcUrl(jdbcPrefix + "/" + schema + "?" + jdbcOptions);
        config.setUsername(user);
        config.setPassword(password);
        config.setConnectionInitSql("SET SESSION time_zone = '+00:00'");
        config.setMaximumPoolSize(poolSize);
        config.setMinimumIdle(Math.min(4, poolSize));
        config.setConnectionTimeout(Duration.ofSeconds(2).toMillis());
        config.setValidationTimeout(Duration.ofMillis(500).toMillis());
        config.addDataSourceProperty("cachePrepStmts", "true");
        config.addDataSourceProperty("prepStmtCacheSize", "250");
        config.addDataSourceProperty("prepStmtCacheSqlLimit", "2048");
        dataSource = new HikariDataSource(config);
        sql = JdbcClient.create(dataSource);
        transactions = new TransactionTemplate(new JdbcTransactionManager(dataSource));
    }

    public JdbcClient sql() {
        return sql;
    }

    public TransactionTemplate transactions() {
        return transactions;
    }

    boolean reachable() {
        try (var connection = dataSource.getConnection()) {
            return connection.isValid(1);
        } catch (SQLException exception) {
            return false;
        }
    }

    @Override
    public void close() {
        dataSource.close();
    }
}
