ALTER TABLE users
  ADD COLUMN course_stamp varchar(2) NULL UNIQUE;

ALTER TABLE radiography_report_lines
  ADD COLUMN review_revision bigint NOT NULL DEFAULT 0,
  ADD COLUMN course_review text NULL;

ALTER TABLE radiography_reports
  ADD COLUMN interpreter_stamp longtext NULL,
  ADD COLUMN quality_stamp longtext NULL;
