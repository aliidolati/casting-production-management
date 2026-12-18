package com.factory.productmanager.task;

import com.factory.productmanager.support.IsolatedMysql;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.EncodedResource;
import static org.junit.jupiter.api.Assertions.*;

@EnabledIfSystemProperty(named = "mysql.tests.enabled", matches = "true")
class PieceLimitsMigrationMysqlTest {
    @Test
    void preexistingPiecesAndDecisionsHaveNoInventedLimits() throws Exception {
        String schema = "piece_limits_upgrade_synthetic";
        try (var connection = IsolatedMysql.connect(schema); var statement = connection.createStatement()) {
            IsolatedMysql.assertOwned(connection, schema);
            statement.execute("CREATE TABLE pieces(id INT PRIMARY KEY, piece_number INT NOT NULL)");
            statement.execute("CREATE TABLE tensile_tests(id INT PRIMARY KEY, piece_id INT REFERENCES pieces(id), status VARCHAR(32))");
            statement.execute("INSERT INTO pieces VALUES(1, 200)");
            statement.execute("INSERT INTO tensile_tests VALUES(1, 1, 'APPROVED')");
            var resource = new ClassPathResource("db/migration/V50__piece_tensile_limits.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(resource, StandardCharsets.UTF_8));
            try (var rows = statement.executeQuery("""
                    SELECT p.piece_number, t.status, p.limit_uts, p.limit_ys, p.limit_el, p.limit_hb,
                           t.limit_uts, t.limit_ys, t.limit_el, t.limit_hb, t.limits_captured
                    FROM pieces p JOIN tensile_tests t ON p.id=t.piece_id
                    """)) {
                assertTrue(rows.next());
                assertEquals(200, rows.getInt(1));
                assertEquals("APPROVED", rows.getString(2));
                for (int i = 3; i <= 11; i++) assertNull(rows.getObject(i));
                assertFalse(rows.next());
            }
        }
    }
}
