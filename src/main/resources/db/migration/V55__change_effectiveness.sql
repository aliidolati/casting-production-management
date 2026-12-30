-- Nullable documents preserve V48 history and its existing optimistic lock.
SET @plan_ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='production_line_changes' AND column_name='evaluation_plan'),
    'SELECT 1', 'ALTER TABLE production_line_changes ADD COLUMN evaluation_plan TEXT NULL');
PREPARE plan_stmt FROM @plan_ddl;
EXECUTE plan_stmt;
DEALLOCATE PREPARE plan_stmt;
SET @review_ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='production_line_changes' AND column_name='evaluation_review'),
    'SELECT 1', 'ALTER TABLE production_line_changes ADD COLUMN evaluation_review TEXT NULL');
PREPARE review_stmt FROM @review_ddl;
EXECUTE review_stmt;
DEALLOCATE PREPARE review_stmt;
