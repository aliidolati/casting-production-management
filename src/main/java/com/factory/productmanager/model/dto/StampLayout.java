package com.factory.productmanager.model.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

/** Scale/opacity in percent, clockwise degrees, offsets as a percentage of available travel. */
public record StampLayout(
        @Min(50) @Max(200) int scale,
        @Min(10) @Max(100) int opacity,
        @Min(-15) @Max(15) int rotation,
        @Min(-100) @Max(100) int x,
        @Min(-100) @Max(100) int y
) {
    public static final StampLayout DEFAULT = new StampLayout(150, 100, 0, 0, 0);
}
