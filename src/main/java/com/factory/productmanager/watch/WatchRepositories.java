package com.factory.productmanager.watch;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

interface WatchDefinitions extends JpaRepository<WatchDefinition, UUID> {
    List<WatchDefinition> findByOwnerIdOrderByCreatedAtDesc(UUID ownerId);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select w from WatchDefinition w where w.id = :id")
    Optional<WatchDefinition> lock(@Param("id") UUID id);
    @Query("select w.id from WatchDefinition w where w.status in (ACTIVE, PAUSED) and w.expiresAt <= :now order by w.expiresAt")
    List<UUID> expired(@Param("now") Instant now, Pageable page);
}

interface WatchTargets extends JpaRepository<WatchTarget, UUID> {
    List<WatchTarget> findByWatchIdOrderById(UUID watchId);
    void deleteByWatchId(UUID watchId);
    @Query("""
            select t from WatchTarget t, WatchDefinition w where t.watchId=w.id and t.pieceId in :ids
            and t.completed=false and w.status=ACTIVE and (w.expiresAt is null or w.expiresAt > :now)
            """)
    List<WatchTarget> forPieces(@Param("ids") Collection<UUID> ids, @Param("now") Instant now);
    @Query("""
            select t from WatchTarget t, WatchDefinition w where t.watchId=w.id and t.pieceId in :ids
            and t.completed=false and w.ownerId=:owner and w.status=ACTIVE and (w.expiresAt is null or w.expiresAt > :now)
            and exists (select p.id from Piece p where p.id=t.pieceId)
            and (:chemistry=true or w.requiredGrants not like '%VIEW_SPECTROMETRY%')
            and (:aging=true or w.requiredGrants not like '%VIEW_AGING_ANALYSIS%')
            """)
    List<WatchTarget> forOwnerAndPieces(@Param("owner") UUID owner, @Param("ids") Collection<UUID> ids,
            @Param("now") Instant now, @Param("chemistry") boolean chemistry, @Param("aging") boolean aging);
    @Query("""
            select t.id from WatchTarget t, WatchDefinition w where t.watchId=w.id and w.status=ACTIVE
            and t.completed=false and t.nextCheck<=:now order by t.nextCheck
            """)
    List<UUID> due(@Param("now") Instant now, Pageable page);
}

interface WatchMatches extends JpaRepository<WatchMatch, UUID> {
    List<WatchMatch> findByWatchIdOrderByOccurredAtDescIdDesc(UUID watchId);
    boolean existsByWatchIdAndPieceIdAndSourceKey(UUID watchId, UUID pieceId, String sourceKey);
    Optional<WatchMatch> findByNotificationId(UUID notificationId);
    long countByWatchId(UUID watchId);
    @Query("""
            select m from WatchMatch m, SystemNotification n where m.notificationId=n.id and n.recipient.id=:owner
            and not exists (select r.id from SystemNotificationRead r where r.notification=n and r.user.id=:owner)
            """)
    List<WatchMatch> unread(@Param("owner") UUID owner);
}

interface WatchQueue extends JpaRepository<WatchOutbox, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from WatchOutbox e where e.availableAt<=:now order by e.id")
    List<WatchOutbox> ready(@Param("now") Instant now, Pageable page);
    List<WatchOutbox> findByOperationIdOrderById(String operationId);
}
