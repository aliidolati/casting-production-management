package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.entity.RadiographyApprovalType;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDateTime;
import java.util.UUID;

public final class RadiographyStampDtos {
    private RadiographyStampDtos() {}

    public enum Action { ASSIGN, APPROVE, RETURN, WITHDRAW, REMOVE }
    public enum State { PENDING, APPROVED, RETURNED }
    public record Code(@NotNull @Size(max = 8) String code) {}
    public record Candidate(UUID id, String name, String code) {}
    public record Decision(@NotNull Action action, UUID userId, @NotNull Long revision,
                           @Size(max = 500) String reason) {}
    public record Course(State state, UUID userId, String name, String code, UUID taskId,
                         UUID interpreterId, LocalDateTime changedAt, String reason) {}
    public record Footer(RadiographyApprovalType type, UUID userId, String approverName,
                         LocalDateTime approvedAt, String signatureDataUrl, StampLayout layout) {}
}
