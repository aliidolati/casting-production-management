package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.entity.ProductionLineChange;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public final class ProductionLineChangeDto {
    private ProductionLineChangeDto() {}

    public enum Kind { FEEDER, GATING, MATERIAL, CHEMISTRY, HEAT, TEMPERATURE, WELDING, PATTERN, MACHINING, OTHER }
    public enum Basis { CASTING, FIRST, SECOND, AGING, MACHINING, WELDING }
    public enum Metric { RT, DEFECTS, PASS, SCRAP, WELD, REPEAT, AGING, RESHOOT }
    public enum Decision { EFFECTIVE, PARTIAL, INEFFECTIVE, NEGATIVE, UNCERTAIN, CONTINUE }

    public record Plan(@NotNull Kind kind, @NotNull Basis basis, @NotNull Metric metric,
                       @NotBlank @Size(max = 500) String goal,
                       @Min(1) @Max(300) int sample,
                       @Min(1) @Max(100) int target,
                       @Size(max = 80) String defect, @Size(max = 200) String courses) {}

    public record Verdict(@NotNull @PositiveOrZero Long version, @NotNull Decision decision,
                          @NotBlank @Size(max = 1500) String note, @NotBlank @Size(max = 64) String snapshot) {}

    public record Review(Decision decision, String note, String author, LocalDate date, String snapshot) {}

    public record Input(
            @NotNull(message = "قطعه را انتخاب کنید") UUID pieceId,
            @NotBlank(message = "تغییر اعمال شده را وارد کنید")
            @Size(max = ProductionLineChange.MAX_DESCRIPTION_LENGTH, message = "توضیح تغییر حداکثر ۲۰۰۰ نویسه است")
            String description,
            @NotNull(message = "تاریخ شروع را وارد کنید") LocalDate startDate,
            LocalDate endDate,
            @NotNull(message = "مسئول را انتخاب کنید") UUID responsibleId,
            @Valid Plan plan
    ) {
        public Input(UUID pieceId, String description, LocalDate startDate, LocalDate endDate, UUID responsibleId) {
            this(pieceId, description, startDate, endDate, responsibleId, null);
        }
    }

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
            String responsibleName, Plan plan
    ) {}

    public record PieceOption(UUID id, int pieceNumber, String pieceName, int definitionRow, boolean archived) {}
    public record ResponsibleOption(UUID id, String name, String username) {}
    public record Options(List<PieceOption> pieces, List<ResponsibleOption> responsibles) {}
}
