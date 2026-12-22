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
    void existingEventChecksAcceptCourseActionsAndKeepBusinessChecks() throws Exception {
        String schema = "rt_events_upgrade_synthetic";
        try (var connection = IsolatedMysql.connect(schema); var s = connection.createStatement()) {
            IsolatedMysql.assertOwned(connection, schema);
            s.execute("CREATE TABLE radiography_workflow_events (id INT PRIMARY KEY, `action` VARCHAR(48) NOT NULL, "
                    + "CHECK (`action` IN ('RADIOGRAPHY_REPORT_STARTED','PART_STAGE_CHANGED')), CHECK(id > 0))");
            s.execute("INSERT INTO radiography_workflow_events VALUES (1,'PART_STAGE_CHANGED')");
            var script = new ClassPathResource("db/migration/V53__radiography_course_events.sql");
            ScriptUtils.executeSqlScript(connection, script);
            ScriptUtils.executeSqlScript(connection, script);
            s.execute("INSERT INTO radiography_workflow_events VALUES (2,'RADIOGRAPHY_COURSE_STAMPED'),"
                    + "(3,'RADIOGRAPHY_COURSE_STAMP_REMOVED')");
            assertThrows(java.sql.SQLException.class, () -> s.execute(
                    "INSERT INTO radiography_workflow_events VALUES (4,'UNKNOWN')"));
            assertThrows(java.sql.SQLException.class, () -> s.execute(
                    "INSERT INTO radiography_workflow_events VALUES (-1,'PART_STAGE_CHANGED')"));
        }
    }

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
