package com.factory.productmanager.model.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/** Scale/opacity in percent, clockwise degrees, x/y preserve older cell-relative offsets. */
public record StampLayout(
        @Min(50) @Max(200) int scale,
        @Min(10) @Max(100) int opacity,
        @Min(-15) @Max(15) int rotation,
        @Min(-100) @Max(100) int x,
        @Min(-100) @Max(100) int y,
        @Valid FooterPosition interpreterPosition,
        @Valid FooterPosition qualityPosition
) {
    /** Centre from the left and top of the printed footer, in hundredths of a percent. */
    public record FooterPosition(
            @NotNull @Min(0) @Max(10000) Integer x,
            @NotNull @Min(0) @Max(10000) Integer y
    ) {}

    public static final StampLayout DEFAULT = new StampLayout(150, 100, 0, 0, 0, null, null);
}
