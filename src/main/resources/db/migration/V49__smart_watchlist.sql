CREATE TABLE IF NOT EXISTS smart_watches (
    id BINARY(16) NOT NULL PRIMARY KEY,
    owner_id BINARY(16) NOT NULL,
    status VARCHAR(20) NOT NULL,
    title VARCHAR(120) NOT NULL,
    settings_json LONGTEXT NOT NULL,
    required_grants VARCHAR(255) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    active_since DATETIME(6) NOT NULL,
    expires_at DATETIME(6),
    last_checked DATETIME(6),
    last_match DATETIME(6),
    last_notification DATETIME(6),
    matches BIGINT NOT NULL,
    group_latched BIT NOT NULL,
    version BIGINT NOT NULL,
    INDEX ix_watch_owner_status (owner_id, status),
    INDEX ix_watch_status_expiry (status, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS smart_watch_targets (
    id BINARY(16) NOT NULL PRIMARY KEY,
    watch_id BINARY(16) NOT NULL,
    piece_id BINARY(16) NOT NULL,
    next_check DATETIME(6),
    last_visible_change DATETIME(6),
    last_notification DATETIME(6),
    state_matches BIT NOT NULL,
    event_matches BIT NOT NULL,
    completed BIT NOT NULL,
    CONSTRAINT uk_watch_target UNIQUE (watch_id, piece_id),
    INDEX ix_watch_target_piece (piece_id, watch_id),
    INDEX ix_watch_target_due (next_check)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS smart_watch_events (
    id BINARY(16) NOT NULL PRIMARY KEY,
    watch_id BINARY(16) NOT NULL,
    piece_id BINARY(16) NOT NULL,
    source_key VARCHAR(128) NOT NULL,
    occurred_at DATETIME(6) NOT NULL,
    condition_text VARCHAR(2000) NOT NULL,
    title VARCHAR(120) NOT NULL,
    priority VARCHAR(16) NOT NULL,
    before_value VARCHAR(1024),
    after_value VARCHAR(1024),
    actor VARCHAR(255),
    required_grants VARCHAR(255) NOT NULL,
    notification_id BINARY(16),
    ends_watch BIT NOT NULL,
    CONSTRAINT uk_watch_match_source UNIQUE (watch_id, piece_id, source_key),
    INDEX ix_watch_history (watch_id, occurred_at),
    INDEX ix_watch_notification (notification_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS smart_watch_outbox (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    operation_id VARCHAR(36) NOT NULL,
    occurred_at DATETIME(6) NOT NULL,
    available_at DATETIME(6) NOT NULL,
    actor VARCHAR(255),
    attempts INT NOT NULL,
    payload LONGTEXT NOT NULL,
    INDEX ix_watch_outbox_ready (available_at, id),
    INDEX ix_watch_outbox_operation (operation_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
