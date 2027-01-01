package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.entity.FurnaceSize;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import lombok.Getter;
import lombok.Setter;
import org.springframework.format.annotation.DateTimeFormat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class AgingAnalysisDto {
    private AgingAnalysisDto() {}

    public enum Metric {
        YS, UTS, EL, Q
    }

    public enum OperationStage {
        STAGE_3, STAGE_4, STAGE_5
    }

    public enum OperationKind {
        AGING, STAGED
    }

    public enum DurationSource {
        RECORDED, PRESCRIBED
    }

    public enum Method {
        IQR, MAD, TREND, MANUAL
    }

    public enum Status {
        TYPICAL, UNUSUAL, INSUFFICIENT
    }

    public enum Period {
        DAY, WEEK, MONTH
    }

    public enum GroupBy {
        DURATION, PROJECT, FURNACE, STAGE, OPERATION
    }

    public enum Sort {
        PROJECT, PART, NUMBER, DATE, STAGE, ROUND, DURATION, TEMPERATURE, FURNACE,
        YS_BEFORE, YS_AFTER, DELTA_YS, RATE_YS, DELTA_UTS, DELTA_EL, DELTA_Q, STATUS
    }

    public enum Exclusion {
        NO_RETURN, AMBIGUOUS_ORDER, INTERVENING_OPERATION, NO_TEST_PAIR, INCONSISTENT_STAGE,
        INVALID_DURATION, MISSING_MEASUREMENT
    }

    @Getter
    @Setter
    public static class Filters {
        @Size(max = 255) private String projectCode;
        @Size(max = 255) private String partName;
        @Positive private Integer pieceNumber;
        @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) private LocalDate dateFrom;
        @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) private LocalDate dateTo;
        private OperationStage stage;
        private OperationKind operationKind;
        @Digits(integer = 4, fraction = 4) @PositiveOrZero private BigDecimal minHours;
        @Digits(integer = 4, fraction = 4) @PositiveOrZero private BigDecimal maxHours;
        @Digits(integer = 5, fraction = 2) private BigDecimal temperature;
        private FurnaceSize furnace;
        @Positive private Integer round;
        @Size(max = 255) private String tensileRecorder;
        @Size(max = 255) private String reviewer;
        @Size(max = 255) private String heatRecorder;
        @Digits(integer = 8, fraction = 6) private BigDecimal minInitialYs;
        @Digits(integer = 8, fraction = 6) private BigDecimal maxInitialYs;
        @Digits(integer = 8, fraction = 6) private BigDecimal minDeltaYs;
        @Digits(integer = 8, fraction = 6) private BigDecimal maxDeltaYs;
        @Digits(integer = 12, fraction = 6) private BigDecimal minRateYs;
        @Digits(integer = 12, fraction = 6) private BigDecimal maxRateYs;
        private boolean unusualOnly;
        private boolean includeArchived;
        private boolean includePrescribed;
        @NotNull private Metric metric = Metric.YS;
        @NotNull private Method method = Method.IQR;
        @Digits(integer = 12, fraction = 6) @PositiveOrZero private BigDecimal manualDelta;
        @Digits(integer = 12, fraction = 6) @PositiveOrZero private BigDecimal manualRate;
        @NotNull private Period period = Period.WEEK;
        @NotNull private GroupBy groupBy = GroupBy.FURNACE;
    }

    public record Options(List<String> projects, List<String> parts, List<Choice> furnaces,
                          List<Choice> stages) {}
    public record Choice(String value, String label) {}
    public record Measure(BigDecimal before, BigDecimal after, BigDecimal delta, BigDecimal rate,
                          int beforeCount, int afterCount) {}
    public record TestInfo(UUID id, int number, String recorder, String status) {}
    public record Flag(Status status, String reason, int referenceCount, Double low, Double high) {}
    public record Row(UUID operationId, UUID pieceId, String projectCode, String partName, int pieceNumber,
                      boolean archived, LocalDate date, String batchCode, OperationStage stage,
                      OperationKind operationKind, Integer round, Integer agingRound, BigDecimal hours, DurationSource durationSource,
                      BigDecimal recordedHours, BigDecimal prescribedHours, BigDecimal temperature,
                      BigDecimal prescribedTemperature, FurnaceSize furnace, String heatRecorder, String reviewer,
                      TestInfo beforeTest, TestInfo afterTest, Map<Metric, Measure> measures, Flag flag) {
        public Row withFlag(Flag newFlag) {
            return new Row(operationId, pieceId, projectCode, partName, pieceNumber, archived, date, batchCode,
                    stage, operationKind, round, agingRound, hours, durationSource, recordedHours, prescribedHours,
                    temperature, prescribedTemperature, furnace, heatRecorder, reviewer, beforeTest, afterTest,
                    measures, newFlag);
        }
    }

    public record Cards(long pieces, int operations, BigDecimal meanHours, BigDecimal meanDeltaYs,
                        BigDecimal medianDeltaYs, BigDecimal maxDeltaYs, BigDecimal meanRateYs, long unusual) {}
    public record PlotPoint(UUID id, double hours, double initial, double delta, boolean unusual,
                            Double low, Double high, Row detail) {}
    public record LinePoint(double x, double y) {}
    public record Fit(double slope, double intercept, Double r2, List<LinePoint> curve) {}
    public record Scatter(List<PlotPoint> points, int total, Double mean, Double median,
                          Fit durationFit, Fit initialFit, List<LinePoint> durationCurve, List<LinePoint> initialCurve) {}
    public record TimeBucket(LocalDate date, int count, Double mean, Double median, Double min, Double max,
                             Double movingAverage, Double trend) {}
    public record HistogramBin(double low, double high, int count, int unusual) {}
    public record Box(String group, int count, double low, double q1, double median, double q3, double high) {}
    public record Summary(Cards cards, Scatter scatter, List<TimeBucket> history, List<HistogramBin> histogram,
                          List<Box> boxes, Map<Exclusion, Integer> excluded, int insufficient, LocalDate firstUnusual,
                          PageResponse<Row> firstPage, List<Row> comparisons, List<Outcome> outcomes) {}
    public record Outcome(Integer round, Integer agingRound, OperationKind kind, String batch, BigDecimal temperature, BigDecimal hours,
                          String status, Map<Metric,Measure> measures) {}
}
