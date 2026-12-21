package com.factory.productmanager.task;

import com.factory.productmanager.support.IsolatedMysql;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfSystemProperty(named = "mysql.tests.enabled", matches = "true")
class RadiographyStampMigrationMysqlTest {
    @Test
    void existingLinesStartWithNoStamp() throws Exception {
        String schema = "rt_stamp_upgrade_synthetic";
        try (var connection = IsolatedMysql.connect(schema); var statement = connection.createStatement()) {
            IsolatedMysql.assertOwned(connection, schema);
            for (String table : new String[]{"users","radiography_reports","radiography_report_lines"}) {
                statement.execute("CREATE TABLE " + table + " (id INT PRIMARY KEY)");
                statement.execute("INSERT INTO " + table + " VALUES (1)");
            }
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V51__radiography_stamps.sql"));
            try (var rows = statement.executeQuery("SELECT * FROM radiography_report_lines")) {
                assertTrue(rows.next());
                assertEquals(0, rows.getLong("review_revision"));
                assertNull(rows.getString("course_review"));
            }
            statement.execute("UPDATE users SET course_stamp='AD'");
            assertThrows(java.sql.SQLException.class, () -> statement.execute("INSERT INTO users VALUES (2,'AD')"));
        }
    }
}
