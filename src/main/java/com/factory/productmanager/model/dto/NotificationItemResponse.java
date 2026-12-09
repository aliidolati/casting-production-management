package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.entity.NotificationType;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.factory.productmanager.watch.WatchNotificationAccess;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
public class NotificationItemResponse {
    private UUID id;
    private NotificationType type;
    private String message;
    private UUID pieceId;
    private String pieceName;
    private Integer pieceNumber;
    private String projectCode;
    private UUID tensileTestId;
    /** فقط برای اعلان‌های وظایف پر است؛ کلیک روی اعلان به همین وظیفه می‌رود */
    private UUID taskId;
    private LocalDateTime createdAt;
    private boolean read;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private WatchNotificationAccess.Detail watch;

    public NotificationItemResponse(UUID id, NotificationType type, String message, UUID pieceId, String pieceName,
                                    Integer pieceNumber, String projectCode, UUID tensileTestId, UUID taskId,
                                    LocalDateTime createdAt, boolean read) {
        this.id = id;
        this.type = type;
        this.message = message;
        this.pieceId = pieceId;
        this.pieceName = pieceName;
        this.pieceNumber = pieceNumber;
        this.projectCode = projectCode;
        this.tensileTestId = tensileTestId;
        this.taskId = taskId;
        this.createdAt = createdAt;
        this.read = read;
    }
}
