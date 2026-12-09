package com.factory.productmanager.watch;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "smart_watch_targets",
        uniqueConstraints = @UniqueConstraint(name = "uk_watch_target", columnNames = {"watch_id","piece_id"}),
        indexes = {@Index(name = "ix_watch_target_piece", columnList = "piece_id,watch_id"),
                @Index(name = "ix_watch_target_due", columnList = "next_check")})
public class WatchTarget {
    @Id @GeneratedValue(strategy = GenerationType.UUID)
    UUID id;
    @Column(nullable = false)
    UUID watchId;
    @Column(nullable = false)
    UUID pieceId;
    Instant nextCheck;
    Instant lastVisibleChange;
    Instant lastNotification;
    boolean stateMatches;
    boolean eventMatches;
    boolean completed;
}
