package com.factory.productmanager.watch;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

import static com.factory.productmanager.watch.WatchModel.*;

@Entity
@Table(name = "smart_watches", indexes = {
        @Index(name = "ix_watch_owner_status", columnList = "owner_id,status"),
        @Index(name = "ix_watch_status_expiry", columnList = "status,expires_at")
})
public class WatchDefinition {
    @Id @GeneratedValue(strategy = GenerationType.UUID)
    UUID id;
    @Column(name = "owner_id", nullable = false, updatable = false)
    UUID ownerId;
    @Enumerated(EnumType.STRING)
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.VARCHAR)
    @Column(nullable = false, length = 20)
    Status status;
    @Column(nullable = false, length = 120)
    String title;
    @Column(columnDefinition = "LONGTEXT", nullable = false)
    String settingsJson;
    @Column(length = 255, nullable = false)
    String requiredGrants;
    @Column(nullable = false, updatable = false)
    Instant createdAt;
    @Column(nullable = false)
    Instant activeSince;
    Instant expiresAt;
    Instant lastChecked;
    Instant lastMatch;
    Instant lastNotification;
    long matches;
    boolean groupLatched;
    @Version
    long version;
}
