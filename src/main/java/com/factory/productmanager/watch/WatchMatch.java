package com.factory.productmanager.watch;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "smart_watch_events",
        uniqueConstraints = @UniqueConstraint(name = "uk_watch_match_source", columnNames = {"watch_id","piece_id","source_key"}),
        indexes = {@Index(name = "ix_watch_history", columnList = "watch_id,occurred_at"),
                @Index(name = "ix_watch_notification", columnList = "notification_id")})
public class WatchMatch {
    @Id @GeneratedValue(strategy = GenerationType.UUID)
    UUID id;
    @Column(nullable = false)
    UUID watchId;
    @Column(nullable = false)
    UUID pieceId;
    @Column(length = 128, nullable = false)
    String sourceKey;
    @Column(nullable = false)
    Instant occurredAt;
    @Column(length = 2000, nullable = false)
    String conditionText;
    @Column(length = 120, nullable = false)
    String title;
    @Column(length = 16, nullable = false)
    String priority;
    @Column(length = 1024)
    String beforeValue;
    @Column(length = 1024)
    String afterValue;
    @Column(length = 255)
    String actor;
    @Column(length = 255, nullable = false)
    String requiredGrants;
    UUID notificationId;
    boolean endsWatch;

    public UUID getPieceId() { return pieceId; }
}
