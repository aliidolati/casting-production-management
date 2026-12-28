package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.entity.HeatBatchKind;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public final class HeatReview {
    private HeatReview() {}
    public record Summary(UUID id, String code, LocalDate date, int pieces, String status,
                          HeatBatchKind suggestion, HeatBatchKind current, String snapshot) {}
    public record Choice(@NotNull UUID id, @NotBlank String snapshot, @NotNull HeatBatchKind kind) {}
    public record Request(boolean automatic, @NotBlank @Size(max=2000) String reason,
                          @NotEmpty List<@NotNull @Valid Choice> choices) {}
}
