-- Old batches stay unclassified until review. Never rewrite piece treatment_stage.
SET @heat_kind_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
    AND table_name='heat_treatment_batches' AND column_name='batch_kind'),
  'SELECT 1', 'ALTER TABLE heat_treatment_batches ADD COLUMN batch_kind VARCHAR(16) NULL'
);
PREPARE heat_kind_stmt FROM @heat_kind_sql;
EXECUTE heat_kind_stmt;
DEALLOCATE PREPARE heat_kind_stmt;
