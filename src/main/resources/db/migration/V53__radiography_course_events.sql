-- Expand only legacy enum-like checks. Preserve other constraints and all existing action codes.
SET @rt_event_checks = (
    SELECT GROUP_CONCAT(CONCAT('DROP CHECK `', REPLACE(tc.CONSTRAINT_NAME, '`', '``'),
        '`, ADD CHECK ((', REPLACE(cc.CHECK_CLAUSE, CONCAT(CHAR(92), CHAR(39)), CHAR(39)),
        ') OR `action` IN (''RADIOGRAPHY_COURSE_STAMPED'', ''RADIOGRAPHY_COURSE_STAMP_REMOVED''))') SEPARATOR ', ')
    FROM information_schema.TABLE_CONSTRAINTS tc
    JOIN information_schema.CHECK_CONSTRAINTS cc
      ON cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
    WHERE tc.TABLE_SCHEMA = DATABASE() AND tc.TABLE_NAME = 'radiography_workflow_events'
      AND tc.CONSTRAINT_TYPE = 'CHECK'
      AND REGEXP_LIKE(REPLACE(REPLACE(cc.CHECK_CLAUSE, '`', ''), CONCAT(CHAR(92), CHAR(39)), CHAR(39)),
          '^[[:space:](]*action[[:space:]]+in[[:space:]]*[(]([[:space:]]*(_[[:alnum:]]+)?''[A-Z0-9_]+''[[:space:]]*,?)+[)][[:space:])]*$', 'i')
      AND (cc.CHECK_CLAUSE NOT LIKE '%RADIOGRAPHY_COURSE_STAMPED%'
        OR cc.CHECK_CLAUSE NOT LIKE '%RADIOGRAPHY_COURSE_STAMP_REMOVED%')
);
SET @rt_event_sql = IF(@rt_event_checks IS NULL, 'DO 0',
    CONCAT('ALTER TABLE radiography_workflow_events ', @rt_event_checks));
PREPARE rt_event_stmt FROM @rt_event_sql;
EXECUTE rt_event_stmt;
DEALLOCATE PREPARE rt_event_stmt;
