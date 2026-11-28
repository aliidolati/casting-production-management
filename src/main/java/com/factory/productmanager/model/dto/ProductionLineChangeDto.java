package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.entity.ProductionLineChange;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public final class ProductionLineChangeDto {
    private ProductionLineChangeDto() {}

    public record Input(
            @NotNull(message = "قطعه را انتخاب کنید") UUID pieceId,
            @NotBlank(message = "تغییر اعمال شده را وارد کنید")
            @Size(max = ProductionLineChange.MAX_DESCRIPTION_LENGTH, message = "توضیح تغییر حداکثر ۲۰۰۰ نویسه است")
            String description,
            @NotNull(message = "تاریخ شروع را وارد کنید") LocalDate startDate,
            LocalDate endDate,
            @NotNull(message = "مسئول را انتخاب کنید") UUID responsibleId
    ) {}

    public record Update(
            @NotNull @PositiveOrZero Long version,
            @NotNull @Valid Input change
    ) {}

    public record Row(
            UUID id,
            long version,
            UUID pieceId,
            int pieceNumber,
            String pieceName,
            int definitionRow,
            String description,
            LocalDate startDate,
            LocalDate endDate,
            UUID responsibleId,
            String responsibleName
    ) {}

    public record PieceOption(UUID id, int pieceNumber, String pieceName, int definitionRow, boolean archived) {}
    public record ResponsibleOption(UUID id, String name, String username) {}
    public record Options(List<PieceOption> pieces, List<ResponsibleOption> responsibles) {}
}
