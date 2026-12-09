package com.factory.productmanager.watch;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "smart_watch_outbox", indexes = {
        @Index(name = "ix_watch_outbox_ready", columnList = "available_at,id"),
        @Index(name = "ix_watch_outbox_operation", columnList = "operation_id,id")
})
class WatchOutbox {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    Long id;
    @Column(nullable = false, length = 36)
    String operationId;
    @Column(nullable = false)
    Instant occurredAt;
    @Column(nullable = false)
    Instant availableAt;
    int attempts;
    @Column(length = 255)
    String actor;
    @Column(columnDefinition = "LONGTEXT", nullable = false)
    String payload;
}
