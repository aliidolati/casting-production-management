package com.factory.productmanager.task;

import com.factory.productmanager.support.IsolatedMysql;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfSystemProperty(named = "mysql.tests.enabled", matches = "true")
class SmartWatchMysqlMigrationTest {
    @Test
    void additiveMigrationIsRepeatableAndLeavesExistingProductionDataIntact() throws Exception {
        String schema = "smart_watch_upgrade_synthetic";
        try (var connection = IsolatedMysql.connect(schema); var sql = connection.createStatement()) {
            IsolatedMysql.assertOwned(connection, schema);
            sql.execute("CREATE TABLE pieces (id BINARY(16) PRIMARY KEY, piece_number INT NOT NULL)");
            sql.execute("INSERT INTO pieces VALUES (UUID_TO_BIN('00000000-0000-0000-0000-000000000009'), 9)");
            var migration = new ClassPathResource("db/migration/V49__smart_watchlist.sql");
            ScriptUtils.executeSqlScript(connection, migration);
            ScriptUtils.executeSqlScript(connection, migration);
            try (var rows = sql.executeQuery("SELECT piece_number FROM pieces")) {
                assertTrue(rows.next());
                assertEquals(9, rows.getInt(1));
            }
            sql.execute("""
                    INSERT INTO smart_watch_outbox (operation_id, occurred_at, available_at, attempts, payload)
                    VALUES ('synthetic', NOW(6), NOW(6), 0, '{}')
                    """);
            try (var rows = sql.executeQuery("SELECT attempts FROM smart_watch_outbox")) {
                assertTrue(rows.next());
                assertEquals(0, rows.getInt(1));
            }
        }
    }
}
