package com.factory.productmanager.repository;

import com.factory.productmanager.model.entity.NotificationType;
import com.factory.productmanager.model.entity.SystemNotification;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * پیام مدیر برای همه، اعلان شخصی برای گیرنده و تأیید خودکار کشش برای کاربران مجاز قابل مشاهده است.
 */
@Repository
public interface SystemNotificationRepository extends JpaRepository<SystemNotification, UUID> {

    String VISIBLE_TO_USER = """
            (n.recipient.id = :userId OR
             (n.recipient IS NULL AND (:includeBroadcast = true OR
              n.type = com.factory.productmanager.model.entity.NotificationType.MANAGER_ANNOUNCEMENT)))
            AND (n.type <> com.factory.productmanager.model.entity.NotificationType.SMART_WATCH_MATCHED
              OR EXISTS (SELECT m.id FROM WatchMatch m WHERE m.notificationId = n.id
                AND EXISTS (SELECT p.id FROM Piece p WHERE p.id = m.pieceId)
                AND (:watchSpectrometry = true OR m.requiredGrants NOT LIKE '%VIEW_SPECTROMETRY%')
                AND (:watchAging = true OR m.requiredGrants NOT LIKE '%VIEW_AGING_ANALYSIS%')))
            """;

    boolean existsByTensileTestId(UUID tensileTestId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT n FROM SystemNotification n WHERE n.tensileTest.id = :testId")
    Optional<SystemNotification> findByTensileTestIdForUpdate(@Param("testId") UUID testId);

    Page<SystemNotification> findByTypeAndRecipientIsNullOrderByCreatedAtDescIdDesc(
            NotificationType type, Pageable pageable
    );

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT n FROM SystemNotification n WHERE n.id = :id AND n.type = :type AND n.recipient IS NULL")
    Optional<SystemNotification> findBroadcastForUpdate(@Param("id") UUID id, @Param("type") NotificationType type);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("SELECT n FROM SystemNotification n WHERE n.id = :id")
    Optional<SystemNotification> findForReceipt(@Param("id") UUID id);

    @Query("SELECT n FROM SystemNotification n WHERE " + VISIBLE_TO_USER + """
              AND NOT EXISTS (
                SELECT 1 FROM SystemNotificationRead r
                WHERE r.notification = n AND r.user.id = :userId AND r.dismissed = true
              )
            ORDER BY n.createdAt DESC
            """)
    List<SystemNotification> findVisibleForUser(
            @Param("userId") UUID userId,
            @Param("includeBroadcast") boolean includeBroadcast,
            @Param("watchSpectrometry") boolean watchSpectrometry,
            @Param("watchAging") boolean watchAging, Pageable pageable
    );

    @Query("SELECT COUNT(n) FROM SystemNotification n WHERE " + VISIBLE_TO_USER + """
              AND NOT EXISTS (
                SELECT 1 FROM SystemNotificationRead r
                WHERE r.notification = n AND r.user.id = :userId
              )
            """)
    long countUnreadForUser(@Param("userId") UUID userId, @Param("includeBroadcast") boolean includeBroadcast,
            @Param("watchSpectrometry") boolean watchSpectrometry, @Param("watchAging") boolean watchAging);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("SELECT n FROM SystemNotification n WHERE " + VISIBLE_TO_USER + """
              AND NOT EXISTS (
                SELECT 1 FROM SystemNotificationRead r
                WHERE r.notification = n AND r.user.id = :userId
              )
            ORDER BY n.id
            """)
    List<SystemNotification> findUnreadForUser(
            @Param("userId") UUID userId,
            @Param("includeBroadcast") boolean includeBroadcast,
            @Param("watchSpectrometry") boolean watchSpectrometry, @Param("watchAging") boolean watchAging
    );

    /** برای جلوگیری از اسپم: اعلان خوانده‌نشده‌ی هم‌نوع برای همین گیرنده و وظیفه (جدیدترین اول) */
    @Query("""
            SELECT n FROM SystemNotification n
            WHERE n.recipient.id = :userId
              AND n.task.id = :taskId
              AND n.type = :type
              AND NOT EXISTS (
                SELECT 1 FROM SystemNotificationRead r
                WHERE r.notification = n AND r.user.id = :userId
              )
            ORDER BY n.createdAt DESC
            """)
    List<SystemNotification> findUnreadByRecipientTaskAndType(
            @Param("userId") UUID userId,
            @Param("taskId") UUID taskId,
            @Param("type") NotificationType type,
            Pageable pageable
    );

    boolean existsByRecipientIdAndDedupeKey(UUID recipientId, String dedupeKey);
}
