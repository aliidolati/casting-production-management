package com.factory.productmanager.task;

import com.factory.productmanager.support.IsolatedMysql;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import java.sql.SQLException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@EnabledIfSystemProperty(named = "mysql.tests.enabled", matches = "true")
class ProductionLineChangeMysqlMigrationTest {
    @Test
    void migrationPreservesExistingPiecesAndSupportsOpenEndedHistory() throws Exception {
        String schema = "production_line_changes_synthetic";
        try (var connection = IsolatedMysql.connect(schema); var sql = connection.createStatement()) {
            IsolatedMysql.assertOwned(connection, schema);
            sql.execute("CREATE TABLE pieces (id BINARY(16) PRIMARY KEY, piece_number INT NOT NULL)");
            sql.execute("INSERT INTO pieces VALUES (UUID_TO_BIN(UUID()), 24)");

            var migration = new ClassPathResource("db/migration/V48__production_line_changes.sql");
            ScriptUtils.executeSqlScript(connection, migration);
            String insert = """
                    INSERT INTO production_line_changes
                        (id, version, piece_id, description, start_date, end_date, responsible_id, responsible_name)
                    SELECT UUID_TO_BIN(UUID()), 0, id, 'اصلاح راهگاه', '2026-11-20', %s,
                           UUID_TO_BIN(UUID()), 'مسئول نمونه' FROM pieces
                    """;
            sql.execute(insert.formatted("NULL"));
            ScriptUtils.executeSqlScript(connection, migration);
            var upgrade = new ClassPathResource("db/migration/V55__change_effectiveness.sql");
            ScriptUtils.executeSqlScript(connection, upgrade);
            sql.execute("UPDATE production_line_changes SET evaluation_plan='{}' WHERE evaluation_review IS NULL");
            ScriptUtils.executeSqlScript(connection, upgrade);
            assertEquals(3819, assertThrows(SQLException.class, () -> sql.execute(insert.formatted("'2026-11-19'"))).getErrorCode());
            try (var rows = sql.executeQuery("""
                    SELECT piece_number, description, evaluation_plan FROM production_line_changes plc JOIN pieces p ON p.id = plc.piece_id
                    WHERE end_date IS NULL
                    """)) {
                assertTrue(rows.next());
                assertEquals("{}", rows.getString("evaluation_plan"));
                assertEquals(24, rows.getInt("piece_number"));
                assertEquals("اصلاح راهگاه", rows.getString("description"));
            }
            sql.execute("DELETE FROM pieces");
            try (var rows = sql.executeQuery("SELECT COUNT(*) FROM production_line_changes")) {
                assertTrue(rows.next());
                assertEquals(0, rows.getInt(1));
            }
        }
    }
}
