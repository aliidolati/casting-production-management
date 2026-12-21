package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.entity.PieceStage;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

public record UpdatePieceHighlightsRequest(
        @NotNull Boolean highlighted,
        @NotEmpty @Size(max = 100) List<@NotNull @Valid Target> pieces
) {
    public record Target(@NotNull UUID id, @NotNull PieceStage currentStage) {}
}
