package com.factory.productmanager.service.trend;

import com.factory.productmanager.model.dto.TensileTrendSampleResponse;
import com.factory.productmanager.model.entity.PieceDefinition;

import java.math.BigDecimal;
import java.util.function.Function;

/**
 * پارامترهای تست کشش که در گزارش روند تحلیل می‌شوند. افزودن پارامتر جدید (مثلاً HB)
 * فقط یک مقدار جدید در این enum می‌خواهد؛ منطق تحلیل برای همه یکی است.
 */
public enum TensileParameter {
    UTS("MPa", TensileTrendSampleResponse::uts, PieceDefinition::getMinUts),
    YS("MPa", TensileTrendSampleResponse::ys, PieceDefinition::getMinYs),
    EL("%", TensileTrendSampleResponse::el, PieceDefinition::getMinEl),
    Q("", TensileTrendSampleResponse::q, definition -> null);

    private final String unit;
    private final Function<TensileTrendSampleResponse, BigDecimal> valueExtractor;
    private final Function<PieceDefinition, BigDecimal> minLimitExtractor;

    TensileParameter(
            String unit,
            Function<TensileTrendSampleResponse, BigDecimal> valueExtractor,
            Function<PieceDefinition, BigDecimal> minLimitExtractor
    ) {
        this.unit = unit;
        this.valueExtractor = valueExtractor;
        this.minLimitExtractor = minLimitExtractor;
    }

    public String unit() {
        return unit;
    }

    public BigDecimal valueOf(TensileTrendSampleResponse sample) {
        return valueExtractor.apply(sample);
    }

    public BigDecimal minLimitOf(PieceDefinition definition) {
        return minLimitExtractor.apply(definition);
    }
}
