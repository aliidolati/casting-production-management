-- Production line change records follow their piece through archive and restore.
CREATE TABLE IF NOT EXISTS production_line_changes (
    id BINARY(16) NOT NULL,
    version BIGINT NOT NULL,
    piece_id BINARY(16) NOT NULL,
    description VARCHAR(2000) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NULL,
    responsible_id BINARY(16) NOT NULL,
    responsible_name VARCHAR(255) NOT NULL,
    PRIMARY KEY (id),
    KEY ix_production_line_change_piece_date (piece_id, start_date, id),
    CONSTRAINT fk_production_line_change_piece FOREIGN KEY (piece_id) REFERENCES pieces (id) ON DELETE CASCADE,
    CONSTRAINT ck_production_line_change_dates CHECK (end_date IS NULL OR end_date >= start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
