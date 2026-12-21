package com.factory.productmanager.repository;

import com.factory.productmanager.model.dto.ProductionLineChangeDto;
import com.factory.productmanager.model.dto.UserDirectoryResponse;
import com.factory.productmanager.model.dto.UserRefResponse;
import com.factory.productmanager.model.entity.Permission;
import com.factory.productmanager.model.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface UserRepository extends JpaRepository<User, UUID> {
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.id = :id")
    Optional<User> lockForPerformance(@Param("id") UUID id);

    Optional<User> findByUsername(String username);

    @Query("""
            select new com.factory.productmanager.model.dto.ProductionLineChangeDto$ResponsibleOption(
                u.id, coalesce(nullif(trim(u.fullName), ''), u.username), u.username)
            from User u
            where u.disabled = false
            order by lower(coalesce(nullif(trim(u.fullName), ''), u.username)), u.username
            """)
    List<ProductionLineChangeDto.ResponsibleOption> findProductionLineChangeResponsibles();

    @Query("""
            SELECT new com.factory.productmanager.model.dto.UserDirectoryResponse(
                u.id, u.username, u.fullName, u.role, u.createdAt, not u.disabled)
            FROM User u
            ORDER BY LOWER(u.username)
            """)
    List<UserDirectoryResponse> findDirectory();

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.username = :username")
    Optional<User> lockForCredentialsByUsername(@Param("username") String username);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.id = :id")
    Optional<User> lockForCredentialsById(@Param("id") UUID id);

    /** Serialize user-administration writes, including competing last-manager changes. */
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u order by u.id")
    List<User> lockForAdministration();

    boolean existsByRoleAndDisabledFalse(com.factory.productmanager.model.entity.Role role);

    boolean existsByUsername(String username);

    @Modifying
    @Query("UPDATE User u SET u.lastActivityAt = :at WHERE u.username = :username")
    int updateLastActivity(@Param("username") String username, @Param("at") LocalDateTime at);

    /**
     * کاربرانی که می‌توانند مسئول وظیفه شوند (حساب فعال + ادمین یا دارای RECEIVE_TASKS).
     * به‌صورت پروجکشن خوانده می‌شود تا کالکشن دسترسی‌های هر کاربر بارگذاری نشود.
     */
    @Query("""
            SELECT new com.factory.productmanager.model.dto.UserRefResponse(u.id, u.username, u.fullName, u.department)
            FROM User u
            WHERE u.disabled = false
              AND (u.role = com.factory.productmanager.model.entity.Role.MANAGER
                   OR :permission MEMBER OF u.permissions)
            ORDER BY LOWER(COALESCE(u.fullName, u.username))
            """)
    List<UserRefResponse> findAssignableUsers(@Param("permission") Permission permission);
    boolean existsByCourseStampAndIdNot(String courseStamp, UUID id);

    java.util.List<com.factory.productmanager.model.entity.User> findByDisabledFalseAndCourseStampIsNotNullOrderByUsernameAsc();
}
