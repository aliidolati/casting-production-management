package com.factory.productmanager.service.aging;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.*;
import java.util.function.ToDoubleFunction;
import java.util.stream.Collectors;
import java.util.stream.DoubleStream;
import java.util.stream.IntStream;

import static com.factory.productmanager.model.dto.AgingAnalysisDto.*;

final class AgingStatistics {
    private static final int MIN_REFERENCE = 20;
    private static final int MAX_REFERENCE = 256;
    private static final int MAX_PLOT_POINTS = 2000;
    private static final double MODIFIED_Z_FACTOR = 3.5 / 0.6744897501960817;
    private static final int[] JALALI_BREAKS = {-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210,
            1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178};

    private AgingStatistics() {}

    private record ReferenceGroup(String project, OperationStage stage, OperationKind kind, String temperature,
                                  String duration, DurationSource source) {}
    private record Bounds(double low, double high) {}
    private record HistoricalModel(Bounds bounds, Fit fit, int count) {}

    static Map<UUID, Flag> classify(List<Row> rows, Filters filters) {
        var result = new HashMap<UUID, Flag>();
        if (filters.getMethod() == Method.MANUAL) {
            rows.forEach(row -> result.put(row.operationId(), manual(row.measures().get(filters.getMetric()), filters)));
            return result;
        }

        // Fit using earlier dates only; rows from the same date never train one another.
        Map<ReferenceGroup, ArrayDeque<Row>> history = new HashMap<>();
        Map<ReferenceGroup, List<Row>> observedToday = new HashMap<>();
        Map<ReferenceGroup, HistoricalModel> dailyModels = new HashMap<>();
        LocalDate day = null;
        for (Row row : rows.stream().sorted(Comparator.comparing(Row::date).thenComparing(Row::operationId)).toList()) {
            if (!row.date().equals(day)) {
                observedToday.forEach((key, priorToday) -> {
                    var records = history.computeIfAbsent(key, ignored -> new ArrayDeque<>());
                    for (var observation : priorToday) {
                        if (records.size() == MAX_REFERENCE) records.removeFirst();
                        records.addLast(observation);
                    }
                });
                observedToday.clear();
                dailyModels.clear();
                day = row.date();
            }
            Measure measure = row.measures().get(filters.getMetric());
            if (measure == null || row.temperature() == null) {
                result.put(row.operationId(), insufficient(measure == null ? "MISSING_METRIC" : "MISSING_TEMPERATURE", 0));
                continue;
            }

            var key = new ReferenceGroup(row.projectCode(), row.stage(), row.operationKind(), bucket(row.temperature(), "5"),
                    filters.getMethod() == Method.TREND ? "" : bucket(row.hours(), "0.25"), row.durationSource());
            var model = dailyModels.computeIfAbsent(key, ignored -> model(history.get(key), filters));
            result.put(row.operationId(), judge(row, measure, model, filters.getMethod()));
            observedToday.computeIfAbsent(key, ignored -> new ArrayList<>()).add(row);
        }
        return result;
    }

    private static HistoricalModel model(Collection<Row> history, Filters filters) {
        if (history == null || history.size() < MIN_REFERENCE
                || history.stream().map(Row::pieceId).distinct().limit(5).count() < 5
                || history.stream().map(Row::batchCode).distinct().limit(3).count() < 3) {
            return new HistoricalModel(null, null, history == null ? 0 : history.size());
        }
        var rows = List.copyOf(history);
        ToDoubleFunction<Row> delta = row -> row.measures().get(filters.getMetric()).delta().doubleValue();
        var values = rows.stream().mapToDouble(delta).sorted().toArray();
        if (filters.getMethod() == Method.IQR) return new HistoricalModel(iqr(values), null, rows.size());
        if (filters.getMethod() == Method.MAD) return new HistoricalModel(mad(values), null, rows.size());
        if (rows.stream().map(row -> bucket(row.hours(), "0.25")).distinct().count() < 3) {
            return new HistoricalModel(null, null, rows.size());
        }
        var fit = fit(rows, row -> row.hours().doubleValue(), delta);
        if (fit == null) return new HistoricalModel(null, null, rows.size());
        var residuals = rows.stream().mapToDouble(row -> delta.applyAsDouble(row) - predict(fit, row.hours().doubleValue()))
                .sorted().toArray();
        return new HistoricalModel(mad(residuals), fit, rows.size());
    }

    private static Flag judge(Row row, Measure value, HistoricalModel model, Method method) {
        if (model.bounds() == null) return insufficient("INSUFFICIENT_REFERENCE", model.count());
        double center = model.fit() == null ? 0 : predict(model.fit(), row.hours().doubleValue());
        if (model.fit() != null && (row.hours().doubleValue() < model.fit().curve().get(0).x()
                || row.hours().doubleValue() > model.fit().curve().get(1).x())) {
            return insufficient("OUTSIDE_REFERENCE_DURATION", model.count());
        }
        double low = model.bounds().low() + center;
        double high = model.bounds().high() + center;
        double delta = value.delta().doubleValue();
        boolean outside = delta < low || delta > high;
        return new Flag(outside ? Status.UNUSUAL : Status.TYPICAL, outside ? method.name() : null, model.count(), low, high);
    }

    private static Flag manual(Measure value, Filters filters) {
        if (value == null) return insufficient("MISSING_METRIC", 0);
        if (filters.getManualDelta() == null && filters.getManualRate() == null) {
            return insufficient("NO_MANUAL_THRESHOLD", 0);
        }
        boolean delta = filters.getManualDelta() != null && value.delta().compareTo(filters.getManualDelta()) > 0;
        boolean rate = filters.getManualRate() != null && value.rate().compareTo(filters.getManualRate()) > 0;
        return new Flag(delta || rate ? Status.UNUSUAL : Status.TYPICAL,
                delta && rate ? "MANUAL_BOTH" : delta ? "MANUAL_DELTA" : rate ? "MANUAL_RATE" : null,
                0, null, null);
    }

    private static Flag insufficient(String reason, int count) {
        return new Flag(Status.INSUFFICIENT, reason, count, null, null);
    }

    private static Bounds iqr(double[] values) {
        double q1 = quantile(values, .25);
        double q3 = quantile(values, .75);
        double spread = (q3 - q1) * 1.5;
        return spread > 0 ? new Bounds(q1 - spread, q3 + spread) : null;
    }

    private static Bounds mad(double[] values) {
        double median = quantile(values, .5);
        var deviations = DoubleStream.of(values).map(value -> Math.abs(value - median)).sorted().toArray();
        double spread = quantile(deviations, .5) * MODIFIED_Z_FACTOR;
        return spread > 0 ? new Bounds(median - spread, median + spread) : null;
    }

    static Scatter scatter(List<Row> rows, Metric metric) {
        ToDoubleFunction<Row> duration = row -> row.hours().doubleValue();
        ToDoubleFunction<Row> initial = row -> row.measures().get(metric).before().doubleValue();
        ToDoubleFunction<Row> delta = row -> row.measures().get(metric).delta().doubleValue();
        var sorted = rows.stream().mapToDouble(delta).sorted().toArray();
        var selected = sample(rows, MAX_PLOT_POINTS);
        var points = selected.stream().map(row -> new PlotPoint(row.operationId(), duration.applyAsDouble(row),
                initial.applyAsDouble(row), delta.applyAsDouble(row), row.flag().status() == Status.UNUSUAL,
                row.flag().low(), row.flag().high(), row)).toList();
        return new Scatter(points, rows.size(), DoubleStream.of(sorted).average().stream().boxed().findFirst().orElse(null),
                sorted.length == 0 ? null : quantile(sorted, .5),
                fit(rows, duration, delta), fit(rows, initial, delta),
                smoothed(rows, duration, delta), smoothed(rows, initial, delta));
    }

    private static List<Row> sample(List<Row> rows, int limit) {
        if (rows.size() <= limit) return rows;
        var unusual = rows.stream().filter(row -> row.flag().status() == Status.UNUSUAL).toList();
        var other = rows.stream().filter(row -> row.flag().status() != Status.UNUSUAL).toList();
        int reserved = Math.min(unusual.size(), other.isEmpty() ? limit : limit * 3 / 4);
        var points = new ArrayList<>(evenly(unusual, reserved));
        points.addAll(evenly(other, Math.min(other.size(), limit - reserved)));
        int remain = limit - points.size();
        if (remain > 0) return evenly(rows, limit);
        return points;
    }

    private static List<Row> evenly(List<Row> rows, int desired) {
        if (desired >= rows.size()) return rows;
        return IntStream.range(0, desired).mapToObj(i -> rows.get((int) ((long) i * rows.size() / desired))).toList();
    }

    private static <T> Fit fit(List<T> rows, ToDoubleFunction<T> x, ToDoubleFunction<T> y) {
        if (rows.size() < 3) return null;
        double mx = rows.stream().mapToDouble(x).average().orElseThrow();
        double my = rows.stream().mapToDouble(y).average().orElseThrow();
        double xx = 0, yy = 0, xy = 0;
        double min = Double.POSITIVE_INFINITY, max = Double.NEGATIVE_INFINITY;
        for (T row : rows) {
            double at = x.applyAsDouble(row), a = at - mx, b = y.applyAsDouble(row) - my;
            xx += a * a;
            yy += b * b;
            xy += a * b;
            min = Math.min(min, at);
            max = Math.max(max, at);
        }
        if (xx == 0) return null;
        double slope = xy / xx;
        double intercept = my - slope * mx;
        return new Fit(slope, intercept, yy == 0 ? null : Math.min(1, xy * xy / (xx * yy)),
                List.of(new LinePoint(min, slope * min + intercept), new LinePoint(max, slope * max + intercept)));
    }

    private static double predict(Fit fit, double x) {
        return fit.slope() * x + fit.intercept();
    }

    private static List<LinePoint> smoothed(List<Row> rows, ToDoubleFunction<Row> x, ToDoubleFunction<Row> y) {
        if (rows.size() < MIN_REFERENCE || rows.stream().mapToDouble(x).distinct().limit(5).count() < 5) return List.of();
        var ordered = rows.stream().sorted(Comparator.comparingDouble(x)).toList();
        int groups = Math.min(12, ordered.size() / 4);
        Map<Double, DoubleSummaryStatistics> values = new TreeMap<>();
        for (int i = 0; i < groups; i++) {
            var group = ordered.subList(i * ordered.size() / groups, (i + 1) * ordered.size() / groups);
            double center = group.stream().mapToDouble(x).average().orElseThrow();
            var summary = values.computeIfAbsent(center, ignored -> new DoubleSummaryStatistics());
            group.forEach(row -> summary.accept(y.applyAsDouble(row)));
        }
        return values.entrySet().stream().map(entry -> new LinePoint(entry.getKey(), entry.getValue().getAverage())).toList();
    }

    static List<TimeBucket> timeline(List<Row> rows, Metric metric, Period period) {
        Map<LocalDate, List<Row>> buckets = rows.stream().collect(Collectors.groupingBy(row -> bucketStart(row.date(), period), TreeMap::new, Collectors.toList()));
        var dates = new ArrayList<>(buckets.keySet());
        var means = new HashMap<LocalDate, Double>();
        var values = new HashMap<LocalDate, double[]>();
        for (var day : dates) {
            var sorted = buckets.get(day).stream().mapToDouble(row -> row.measures().get(metric).delta().doubleValue()).sorted().toArray();
            values.put(day, sorted);
            means.put(day, DoubleStream.of(sorted).average().orElseThrow());
        }
        var model = fit(dates, date -> ChronoUnit.DAYS.between(dates.get(0), date), means::get);
        return dates.stream().map(day -> {
            var array = values.get(day);
            var prior = previous(day, period);
            var twice = previous(prior, period);
            Double moving = means.containsKey(prior) && means.containsKey(twice)
                    ? (means.get(day) + means.get(prior) + means.get(twice)) / 3 : null;
            return new TimeBucket(day, array.length, means.get(day), quantile(array, .5), array[0], array[array.length - 1],
                    moving, model == null ? null : predict(model, ChronoUnit.DAYS.between(dates.get(0), day)));
        }).toList();
    }

    static LocalDate bucketStart(LocalDate date, Period period) {
        return switch (period) {
            case DAY -> date;
            case WEEK -> date.with(TemporalAdjusters.previousOrSame(DayOfWeek.SATURDAY));
            case MONTH -> jalaliMonthStart(date);
        };
    }

    private static LocalDate previous(LocalDate date, Period period) {
        return bucketStart(date.minusDays(1), period);
    }

    private static LocalDate jalaliMonthStart(LocalDate date) {
        int gregorianYear = date.getYear();
        if (gregorianYear < 561 || gregorianYear >= 3799) return date.withDayOfMonth(1);
        var first = nowruz(gregorianYear);
        if (date.isBefore(first)) first = nowruz(gregorianYear - 1);
        long dayOfYear = ChronoUnit.DAYS.between(first, date);
        long dayOfMonth = dayOfYear < 186 ? dayOfYear % 31 : (dayOfYear - 186) % 30;
        return date.minusDays(dayOfMonth);
    }

    // Same Nowruz calculation as static/js/jalali.js, with signed integer division.
    private static LocalDate nowruz(int gregorianYear) {
        int year = gregorianYear - 621;
        int previous = JALALI_BREAKS[0];
        int leapJ = -14;
        int jump = 0;
        for (int i = 1; i < JALALI_BREAKS.length; i++) {
            int boundary = JALALI_BREAKS[i];
            jump = boundary - previous;
            if (year < boundary) break;
            leapJ += jump / 33 * 8 + jump % 33 / 4;
            previous = boundary;
        }
        int n = year - previous;
        leapJ += n / 33 * 8 + (n % 33 + 3) / 4;
        if (jump % 33 == 4 && jump - n == 4) leapJ++;
        int leapG = gregorianYear / 4 - ((gregorianYear / 100 + 1) * 3) / 4 - 150;
        return LocalDate.of(gregorianYear, 3, 20 + leapJ - leapG);
    }

    static List<HistogramBin> histogram(List<Row> rows, Metric metric) {
        if (rows.isEmpty()) return List.of();
        double[] x = rows.stream().mapToDouble(row -> row.measures().get(metric).delta().doubleValue()).sorted().toArray();
        double range = x[x.length - 1] - x[0];
        if (range == 0) {
            double width = metric == Metric.Q ? .01 : 1;
            return List.of(new HistogramBin(x[0] - width / 2, x[0] + width / 2, x.length,
                    (int) rows.stream().filter(row -> row.flag().status() == Status.UNUSUAL).count()));
        }
        int target = Math.min(24, Math.max(4, (int) Math.ceil(Math.sqrt(rows.size()))));
        double width = Math.pow(10, Math.floor(Math.log10(range / target)));
        double units = range / target / width;
        width *= units <= 1 ? 1 : units <= 2 ? 2 : units <= 5 ? 5 : 10;
        double start = Math.floor(x[0] / width) * width;
        int count = Math.max(1, (int) Math.ceil((x[x.length - 1] - start) / width));
        int[] counts = new int[count], unusual = new int[count];
        for (var row : rows) {
            double delta = row.measures().get(metric).delta().doubleValue();
            int bin = Math.max(0, Math.min(count - 1, (int) Math.floor((delta - start) / width)));
            counts[bin]++;
            if (row.flag().status() == Status.UNUSUAL) unusual[bin]++;
        }
        List<HistogramBin> bins = new ArrayList<>();
        for (int i = 0; i < count; i++) bins.add(new HistogramBin(start + i * width, start + (i + 1) * width, counts[i], unusual[i]));
        return bins;
    }

    static List<Box> boxes(List<Row> rows, Metric metric, GroupBy by) {
        Map<String, List<Row>> grouped = rows.stream().filter(row -> by != GroupBy.FURNACE || row.furnace() != null)
                .collect(Collectors.groupingBy(row -> switch (by) {
                    case DURATION -> bucket(row.hours(), "0.25");
                    case PROJECT -> row.projectCode();
                    case FURNACE -> row.furnace().getLabel();
                    case STAGE -> row.stage().name();
                    case OPERATION -> row.operationKind().name();
                }));
        return grouped.entrySet().stream().filter(entry -> entry.getValue().size() >= 5)
                .sorted(Comparator.<Map.Entry<String, List<Row>>>comparingInt(entry -> entry.getValue().size())
                        .reversed().thenComparing(Map.Entry::getKey)).limit(12).map(entry -> {
                    double[] a = entry.getValue().stream().mapToDouble(row -> row.measures().get(metric).delta().doubleValue())
                            .sorted().toArray();
                    var bounds = iqr(a);
                    double low = bounds == null ? a[0] : DoubleStream.of(a).filter(value -> value >= bounds.low()).findFirst().orElse(a[0]);
                    double high = bounds == null ? a[a.length - 1] : DoubleStream.of(a).filter(value -> value <= bounds.high()).reduce((l, r) -> r).orElse(a[a.length - 1]);
                    return new Box(entry.getKey(), a.length, low, quantile(a, .25), quantile(a, .5), quantile(a, .75), high);
                }).toList();
    }

    private static String bucket(BigDecimal number, String size) {
        var width = new BigDecimal(size);
        return number.divide(width, 0, RoundingMode.HALF_UP).multiply(width).stripTrailingZeros().toPlainString();
    }

    private static double quantile(double[] sorted, double p) {
        double position = (sorted.length - 1) * p;
        int before = (int) position;
        return sorted[before] + (position - before) * (sorted[(int) Math.ceil(position)] - sorted[before]);
    }
}
