-- Apply once to a pre-V50 schema, before application deployment. Legacy records never had a historical basis.
ALTER TABLE pieces
    ADD COLUMN limit_uts DECIMAL(10,2) NULL,
    ADD COLUMN limit_ys DECIMAL(10,2) NULL,
    ADD COLUMN limit_el DECIMAL(10,2) NULL,
    ADD COLUMN limit_hb DECIMAL(10,2) NULL;
ALTER TABLE tensile_tests
    ADD COLUMN limit_uts DECIMAL(10,2) NULL,
    ADD COLUMN limit_ys DECIMAL(10,2) NULL,
    ADD COLUMN limit_el DECIMAL(10,2) NULL,
    ADD COLUMN limit_hb DECIMAL(10,2) NULL,
    ADD COLUMN limits_captured BIT(1) NULL;
