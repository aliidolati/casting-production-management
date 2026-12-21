package com.factory.productmanager.task;

import com.factory.productmanager.support.IsolatedMysql;
import com.factory.productmanager.support.MysqlTestContextInitializer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import java.sql.SQLIntegrityConstraintViolationException;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfSystemProperty(named = "mysql.tests.enabled", matches = "true")
@ActiveProfiles("highlights-mysql")
@ContextConfiguration(initializers = MysqlTestContextInitializer.class)
class PieceHighlightMysqlIntegrationTest extends PieceHighlightIntegrationTest {
    @Test
    void migrationPreservesPiecesAndCascadesOnlyDeletedBookmarks() throws Exception {
        String schema = "highlights_upgrade_synthetic";
        try (var connection = IsolatedMysql.connect(schema); var sql = connection.createStatement()) {
            IsolatedMysql.assertOwned(connection, schema);
            sql.execute("CREATE TABLE pieces(id BINARY(16) PRIMARY KEY, piece_number INT NOT NULL)");
            sql.execute("CREATE TABLE users(id BINARY(16) PRIMARY KEY)");
            sql.execute("INSERT INTO pieces VALUES (0x01, 42), (0x02, 43)");
            sql.execute("INSERT INTO users VALUES (0x03), (0x04)");
            var migration = new ClassPathResource("db/migration/V52__piece_highlights.sql");
            ScriptUtils.executeSqlScript(connection, migration);
            sql.execute("INSERT INTO piece_highlights VALUES (0x05, 0x03, 0x01), (0x06, 0x04, 0x01), (0x07, 0x03, 0x02)");
            ScriptUtils.executeSqlScript(connection, migration);
            assertThrows(SQLIntegrityConstraintViolationException.class,
                    () -> sql.execute("INSERT INTO piece_highlights VALUES (0x08, 0x03, 0x01)"));
            sql.execute("DELETE FROM users WHERE id = CAST(0x04 AS BINARY(16))");
            sql.execute("DELETE FROM pieces WHERE piece_number = 43");
            try (var rows = sql.executeQuery("SELECT p.piece_number FROM piece_highlights h JOIN pieces p ON p.id = h.piece_id")) {
                assertTrue(rows.next());
                assertEquals(42, rows.getInt(1));
                assertFalse(rows.next());
            }
            try (var rows = sql.executeQuery("SELECT COUNT(*) FROM piece_highlights")) {
                assertTrue(rows.next());
                assertEquals(1, rows.getInt(1));
            }
        }
    }
}
