package com.factory.productmanager.model.dto;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;

public final class PieceLimitsDto {
    private PieceLimitsDto() {}

    public record Values(BigDecimal uts, BigDecimal ys, BigDecimal el, BigDecimal hb) {}
    public record View(long version, Values base, Values overrides, Values effective) {}
    public record Change(
            @NotNull Long version, @NotNull Values base,
            @Digits(integer=8, fraction=2) @PositiveOrZero BigDecimal uts,
            @Digits(integer=8, fraction=2) @PositiveOrZero BigDecimal ys,
            @Digits(integer=8, fraction=2) @PositiveOrZero BigDecimal el,
            @Digits(integer=8, fraction=2) @PositiveOrZero BigDecimal hb,
            boolean reset, @NotBlank @Size(max=500) String reason) {}
}
