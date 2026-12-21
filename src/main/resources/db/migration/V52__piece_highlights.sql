CREATE TABLE IF NOT EXISTS piece_highlights (
    id BINARY(16) NOT NULL PRIMARY KEY,
    user_id BINARY(16) NOT NULL,
    piece_id BINARY(16) NOT NULL,
    CONSTRAINT uk_highlight_owner_piece UNIQUE (user_id, piece_id),
    INDEX idx_highlight_piece (piece_id),
    CONSTRAINT fk_highlight_owner FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_highlight_piece FOREIGN KEY (piece_id) REFERENCES pieces(id) ON DELETE CASCADE
) ENGINE=InnoDB;
