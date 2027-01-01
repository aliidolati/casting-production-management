package com.factory.productmanager.service.aging;

import com.factory.productmanager.exception.ResourceNotFoundException;
import com.factory.productmanager.model.dto.PageResponse;
import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.AgingAnalysisRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.factory.productmanager.model.dto.AgingAnalysisDto.*;

@Service
@Transactional(readOnly = true)
@RequiredArgsConstructor
public class AgingAnalysisService {
    private static final int READ_BATCH_SIZE = 256;
    private static final BigDecimal TWO = BigDecimal.valueOf(2);
    private final AgingAnalysisRepository repository;

    private record Report(List<Row> rows, Map<Exclusion, Integer> excluded) {}

    public Options options() {
        var furnaces = Arrays.stream(FurnaceSize.values()).map(furnace -> new Choice(furnace.name(), furnace.getLabel())).toList();
        var stages = Arrays.stream(OperationStage.values()).map(stage -> new Choice(stage.name(), stageName(stage))).toList();
        return new Options(repository.projects(), repository.parts(), furnaces, stages);
    }

    public Summary summary(Filters filters, int size, Sort sort, boolean ascending) {
        var report = report(filters);
        var sorted = sorted(report.rows(), sort, ascending);
        var metricRows = sorted.stream().filter(row -> row.measures().containsKey(filters.getMetric())).toList();
        return new Summary(cards(sorted), AgingStatistics.scatter(metricRows, filters.getMetric()),
                AgingStatistics.timeline(metricRows, filters.getMetric(), filters.getPeriod()),
                AgingStatistics.histogram(metricRows, filters.getMetric()),
                AgingStatistics.boxes(metricRows, filters.getMetric(), filters.getGroupBy()), report.excluded(),
                (int) sorted.stream().filter(row -> row.flag().status() == Status.INSUFFICIENT).count(),
                sorted.stream().filter(row -> row.flag().status() == Status.UNUSUAL).map(Row::date).min(Comparator.naturalOrder()).orElse(null),
                page(sorted, 0, size), sorted(metricRows, Sort.DATE, false).stream().limit(6).toList(),
                sorted.stream().map(r -> new Outcome(r.round(), r.agingRound(), r.operationKind(), r.batchCode(), r.temperature(), r.recordedHours(),
                        r.afterTest().status(), r.measures())).toList());
    }

    public PageResponse<Row> rows(Filters filters, int page, int size, Sort sort, boolean ascending, boolean measuredOnly) {
        var rows = report(filters).rows();
        if (measuredOnly) rows = rows.stream().filter(row -> row.measures().containsKey(filters.getMetric())).toList();
        return page(sorted(rows, sort, ascending), page, size);
    }

    public Row detail(Filters filters, UUID operationId) {
        return report(filters).rows().stream().filter(row -> row.operationId().equals(operationId)).findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("نوبت معتبر در گزارش پیدا نشد"));
    }

    // The existing report clears its persistence context after each batch.
    @Transactional(readOnly = true, propagation = org.springframework.transaction.annotation.Propagation.REQUIRES_NEW)
    public Optional<Measure> unusualIncrease(Row pair, Metric metric) {
        Filters filters = new Filters();
        filters.setProjectCode(pair.projectCode());
        filters.setPartName(pair.partName());
        filters.setPieceNumber(pair.pieceNumber());
        filters.setDateFrom(pair.date());
        filters.setDateTo(pair.date());
        filters.setIncludeArchived(true);
        filters.setMetric(metric);
        filters.setUnusualOnly(true);
        return report(filters).rows().stream()
                .filter(row -> row.operationId().equals(pair.operationId()))
                .map(row -> row.measures().get(metric))
                .filter(Objects::nonNull).filter(value -> value.delta().signum() > 0).findFirst();
    }

    public void csv(OutputStream output, Filters filters, Sort sort, boolean ascending) throws IOException {
        var rows = sorted(report(filters).rows(), sort, ascending);
        var writer = new OutputStreamWriter(output, StandardCharsets.UTF_8);
        writer.write("\uFEFFکد پروژه,نام قطعه,شماره قطعه,تاریخ عملیات,کد محموله,مرحله,نوع عملیات,نوبت,مدت تحلیل (ساعت),منبع مدت,مدت ثبت‌شده,مدت تجویزی,دمای ثبت‌شده,دمای تجویزی,کوره,ثبت‌کننده عملیات,مسئول تعیین‌تکلیف,تست قبل,تست بعد,ثبت‌کننده تست قبل,ثبت‌کننده تست بعد,YS قبل,YS بعد,ΔYS,ΔYS/h,UTS قبل,UTS بعد,ΔUTS,ΔUTS/h,EL قبل,EL بعد,ΔEL,ΔEL/h,Q قبل,Q بعد,ΔQ,ΔQ/h,پارامتر آماری,روش,وضعیت آماری,دلیل,تعداد مرجع,بایگانی\r\n");
        for (Row row : rows) {
            var cells = new ArrayList<>(List.of(csvText(row.projectCode()), csvText(row.partName()),
                    String.valueOf(row.pieceNumber()), row.date().toString(), csvText(row.batchCode()), stageName(row.stage()),
                    row.operationKind() == OperationKind.AGING ? "پیرسازی" : "عملیات مرحله‌ای", number(row.round()), number(row.hours()),
                    row.durationSource() == DurationSource.RECORDED ? "ثبت‌شده" : "تجویزی", number(row.recordedHours()),
                    number(row.prescribedHours()), number(row.temperature()), number(row.prescribedTemperature()),
                    row.furnace() == null ? "" : row.furnace().getLabel(), csvText(row.heatRecorder()), csvText(row.reviewer()),
                    number(row.beforeTest().number()), number(row.afterTest().number()), csvText(row.beforeTest().recorder()),
                    csvText(row.afterTest().recorder())));
            for (Metric metric : Metric.values()) {
                var value = row.measures().get(metric);
                cells.addAll(value == null ? List.of("", "", "", "") : List.of(number(value.before()), number(value.after()),
                        number(value.delta()), number(value.rate())));
            }
            cells.addAll(List.of(filters.getMetric().name(), filters.getMethod().name(), statusName(row.flag().status()),
                    csvText(row.flag().reason()), number(row.flag().referenceCount()), row.archived() ? "بله" : "خیر"));
            writer.write(String.join(",", cells));
            writer.write("\r\n");
        }
        writer.flush();
    }

    private Report report(Filters filters) {
        validate(filters);
        var pool = new ArrayList<Row>();
        var reportCandidates = new HashSet<UUID>();
        Map<Exclusion, Integer> excluded = new EnumMap<>(Exclusion.class);
        UUID after = null;
        String project = filterText(filters.getProjectCode());
        while (true) {
            var ids = repository.pieceIds(project, filters.getDateTo(), filters.isIncludeArchived(), after, READ_BATCH_SIZE);
            if (ids.isEmpty()) break;
            var operations = group(repository.operations(ids), entry -> entry.getPiece().getId());
            var tests = group(repository.tests(ids), entry -> entry.getPiece().getId());
            var main = group(repository.mainStages(ids), entry -> entry.getPiece().getId());
            var heat = group(repository.heatStages(ids), entry -> entry.getPiece().getId());
            for (var id : ids) {
                for (var match : AgingPairs.match(operations.getOrDefault(id, List.of()), tests.getOrDefault(id, List.of()),
                        main.getOrDefault(id, List.of()), heat.getOrDefault(id, List.of()), filters.isIncludePrescribed())) {
                    if (filters.getDateTo() != null && AgingPairs.date(match.operation()).isAfter(filters.getDateTo())) continue;
                    if (match.row() != null) pool.add(match.row());
                    if (!inScope(match, filters)) continue;
                    if (match.row() != null && rowMatches(match.row(), filters)) reportCandidates.add(match.row().operationId());
                    if (match.exclusion() != null && !hasCalculatedFilter(filters)) excluded.merge(match.exclusion(), 1, Integer::sum);
                }
            }
            repository.releaseReadBatch();
            if (ids.size() < READ_BATCH_SIZE) break;
            after = ids.get(ids.size() - 1);
        }

        if (reportCandidates.isEmpty()) return new Report(List.of(), excluded);
        var flags = AgingStatistics.classify(pool, filters);
        var rows = pool.stream().filter(row -> reportCandidates.contains(row.operationId()))
                .map(row -> row.withFlag(flags.get(row.operationId())))
                .filter(row -> !filters.isUnusualOnly() || row.flag().status() == Status.UNUSUAL).toList();
        return new Report(rows, excluded);
    }

    private static boolean inScope(AgingPairs.Matched match, Filters filters) {
        var operation = match.operation();
        var piece = operation.getPiece();
        var date = AgingPairs.date(operation);
        var kind = AgingPairs.isAging(operation) ? OperationKind.AGING : OperationKind.STAGED;
        return (filters.getDateFrom() == null || !date.isBefore(filters.getDateFrom()))
                && (filters.getStage() == null || filters.getStage() == match.stage())
                && (filters.getOperationKind() == null || filters.getOperationKind() == kind)
                && equalText(piece.getPieceDefinition().getPieceName(), filters.getPartName())
                && (filters.getPieceNumber() == null || filters.getPieceNumber().equals(piece.getPieceNumber()))
                && (filters.getFurnace() == null || filters.getFurnace() == operation.getBatch().getFurnaceSize())
                && (filters.getTemperature() == null || within(operation.getBatch().getTemperatureC(), filters.getTemperature(), filters.getTemperature()))
                && equalText(operation.getCreatedBy(), filters.getHeatRecorder());
    }

    private static boolean rowMatches(Row row, Filters filters) {
        var ys = row.measures().get(Metric.YS);
        var recorder = filterText(filters.getTensileRecorder());
        return (filters.getRound() == null || filters.getRound().equals(row.round()))
                && equalText(row.reviewer(), filters.getReviewer())
                && (recorder == null || equalText(row.beforeTest().recorder(), recorder) || equalText(row.afterTest().recorder(), recorder))
                && within(row.hours(), filters.getMinHours(), filters.getMaxHours())
                && within(ys == null ? null : ys.before(), filters.getMinInitialYs(), filters.getMaxInitialYs())
                && within(ys == null ? null : ys.delta(), filters.getMinDeltaYs(), filters.getMaxDeltaYs())
                && within(ys == null ? null : ys.rate(), filters.getMinRateYs(), filters.getMaxRateYs());
    }

    private static boolean hasCalculatedFilter(Filters f) {
        return f.getMinHours() != null || f.getMaxHours() != null || f.getRound() != null || f.getReviewer() != null
                || f.getTensileRecorder() != null || f.getMinInitialYs() != null || f.getMaxInitialYs() != null
                || f.getMinDeltaYs() != null || f.getMaxDeltaYs() != null || f.getMinRateYs() != null || f.getMaxRateYs() != null
                || f.isUnusualOnly();
    }

    private static boolean within(BigDecimal value, BigDecimal minimum, BigDecimal maximum) {
        return (minimum == null || value != null && value.compareTo(minimum) >= 0)
                && (maximum == null || value != null && value.compareTo(maximum) <= 0);
    }

    private static boolean equalText(String actual, String requested) {
        String normalized = filterText(requested);
        return normalized == null || normalized.equals(filterText(actual));
    }

    private static String filterText(String text) {
        return text == null || text.isBlank() ? null : text.strip().toLowerCase(Locale.ROOT);
    }

    private static void validate(Filters f) {
        if (f.getDateFrom() != null && f.getDateTo() != null && f.getDateFrom().isAfter(f.getDateTo())) {
            throw new IllegalArgumentException("ابتدای بازه تاریخ باید پیش از انتهای آن باشد");
        }
        validateRange(f.getMinHours(), f.getMaxHours());
        validateRange(f.getMinInitialYs(), f.getMaxInitialYs());
        validateRange(f.getMinDeltaYs(), f.getMaxDeltaYs());
        validateRange(f.getMinRateYs(), f.getMaxRateYs());
    }

    private static void validateRange(BigDecimal min, BigDecimal max) {
        if (min != null && max != null && min.compareTo(max) > 0) {
            throw new IllegalArgumentException("حداقل بازه عددی باید کوچک‌تر یا برابر حداکثر باشد");
        }
    }

    private static <T> Map<UUID, List<T>> group(List<T> rows, Function<T, UUID> pieceId) {
        return rows.stream().collect(Collectors.groupingBy(pieceId));
    }

    private static Cards cards(List<Row> rows) {
        var values = rows.stream().map(row -> row.measures().get(Metric.YS)).filter(Objects::nonNull).toList();
        var delta = values.stream().map(Measure::delta).sorted().toList();
        BigDecimal median = delta.isEmpty() ? null : delta.size() % 2 == 1 ? delta.get(delta.size() / 2)
                : delta.get(delta.size() / 2 - 1).add(delta.get(delta.size() / 2)).divide(TWO);
        return new Cards(rows.stream().map(Row::pieceId).distinct().count(), rows.size(),
                rows.isEmpty() ? null : AgingPairs.mean(rows.stream().map(Row::hours).toList()),
                delta.isEmpty() ? null : AgingPairs.mean(delta), median, delta.isEmpty() ? null : delta.get(delta.size() - 1),
                values.isEmpty() ? null : AgingPairs.mean(values.stream().map(Measure::rate).toList()),
                rows.stream().filter(row -> row.flag().status() == Status.UNUSUAL).count());
    }

    private static List<Row> sorted(List<Row> rows, Sort sort, boolean ascending) {
        Comparator<Row> comparator = switch (sort) {
            case PROJECT -> by(Row::projectCode, ascending);
            case PART -> by(Row::partName, ascending);
            case NUMBER -> by(Row::pieceNumber, ascending);
            case DATE -> by(Row::date, ascending);
            case STAGE -> by(Row::stage, ascending);
            case ROUND -> by(Row::round, ascending);
            case DURATION -> by(Row::hours, ascending);
            case TEMPERATURE -> by(Row::temperature, ascending);
            case FURNACE -> by(Row::furnace, ascending);
            case YS_BEFORE -> by(row -> measurement(row, Metric.YS, Measure::before), ascending);
            case YS_AFTER -> by(row -> measurement(row, Metric.YS, Measure::after), ascending);
            case DELTA_YS -> by(row -> measurement(row, Metric.YS, Measure::delta), ascending);
            case RATE_YS -> by(row -> measurement(row, Metric.YS, Measure::rate), ascending);
            case DELTA_UTS -> by(row -> measurement(row, Metric.UTS, Measure::delta), ascending);
            case DELTA_EL -> by(row -> measurement(row, Metric.EL, Measure::delta), ascending);
            case DELTA_Q -> by(row -> measurement(row, Metric.Q, Measure::delta), ascending);
            case STATUS -> by(row -> row.flag().status(), ascending);
        };
        return rows.stream().sorted(comparator.thenComparing(Row::operationId)).toList();
    }

    private static <T extends Comparable<? super T>> Comparator<Row> by(Function<Row, T> getter, boolean ascending) {
        return Comparator.comparing(getter, Comparator.nullsLast(ascending ? Comparator.<T>naturalOrder() : Comparator.<T>reverseOrder()));
    }

    private static BigDecimal measurement(Row row, Metric metric, Function<Measure, BigDecimal> get) {
        var measure = row.measures().get(metric);
        return measure == null ? null : get.apply(measure);
    }

    private static PageResponse<Row> page(List<Row> rows, int page, int size) {
        page = Math.max(0, page);
        size = Math.max(1, Math.min(100, size));
        int start = (int) Math.min(rows.size(), (long) page * size);
        return new PageResponse<>(rows.subList(start, Math.min(rows.size(), start + size)), rows.size(), page, size,
                (int) ((rows.size() + (long) size - 1) / size));
    }

    private static String number(Number value) {
        if (value == null) return "";
        return value instanceof BigDecimal decimal ? decimal.stripTrailingZeros().toPlainString() : value.toString();
    }

    private static String csvText(String value) {
        if (value == null) return "";
        String leading = value.stripLeading();
        if ((!leading.isEmpty() && "=+-@＝＋－＠".indexOf(leading.charAt(0)) >= 0)
                || value.startsWith("\t") || value.startsWith("\r") || value.startsWith("\n")) value = "'" + value;
        return "\"" + value.replace("\"", "\"\"") + "\"";
    }

    private static String statusName(Status status) {
        return switch (status) {
            case TYPICAL -> "در محدوده";
            case UNUSUAL -> "غیرمعمول";
            case INSUFFICIENT -> "داده کافی نیست";
        };
    }

    private static String stageName(OperationStage stage) {
        return switch (stage) {
            case STAGE_3 -> "مرحله سوم";
            case STAGE_4 -> "مرحله چهارم";
            case STAGE_5 -> "مرحله پنجم";
        };
    }
}
