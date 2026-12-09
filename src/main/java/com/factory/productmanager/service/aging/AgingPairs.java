package com.factory.productmanager.service.aging;

import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.service.TensileQualityIndex;

import java.math.BigDecimal;
import java.math.MathContext;
import java.text.Normalizer;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

import static com.factory.productmanager.model.dto.AgingAnalysisDto.*;

public final class AgingPairs {
    static final MathContext DECIMALS = MathContext.DECIMAL128;

    private AgingPairs() {}

    record Matched(PieceHeatTreatment operation, OperationStage stage, Row row, Exclusion exclusion) {}
    private record Visit(LocalDateTime start, LocalDateTime end, List<String> stages) {
        boolean covers(LocalDate date) {
            return !date.isBefore(start.toLocalDate()) && !date.isAfter(end.toLocalDate());
        }

        boolean contains(LocalDateTime time) {
            return time != null && !time.isBefore(start) && time.isBefore(end);
        }
    }

    static List<Matched> match(List<PieceHeatTreatment> operations, List<TensileTest> tests,
                               List<PieceStageHistory> main, List<PieceSubStageHistory> sub,
                               boolean includePrescribed) {
        List<Visit> visits = visits(main, sub);
        Map<UUID, List<Visit>> possibleVisits = new HashMap<>();
        Map<Visit, List<PieceHeatTreatment>> visitOperations = new HashMap<>();
        for (var operation : operations) {
            var possible = possibleVisits(operation, visits, tests);
            possibleVisits.put(operation.getId(), possible);
            for (var visit : possible) visitOperations.computeIfAbsent(visit, key -> new ArrayList<>()).add(operation);
        }

        var ordered = operations.stream().sorted(Comparator.comparing(AgingPairs::date)).toList();
        Map<UUID, OperationStage> resolved = new HashMap<>();
        Map<LocalDate, Integer> operationsPerDay = new HashMap<>();
        var candidates = ordered.stream().filter(operation -> {
            var stage = resolveStage(operation, possibleVisits.get(operation.getId()));
            resolved.put(operation.getId(), stage);
            return stage != null || parseStage(operation.getTreatmentStage()) != null || isAging(operation)
                    || !isEarlierStage(operation.getTreatmentStage())
                    && possibleVisits.get(operation.getId()).stream().flatMap(visit -> visit.stages().stream())
                    .anyMatch(value -> parseStage(value) != null);
        }).toList();
        candidates.forEach(operation -> operationsPerDay.merge(date(operation), 1, Integer::sum));
        List<Matched> results = new ArrayList<>();
        boolean knownOrder = true;
        for (int i = 0; i < candidates.size(); i++) {
            var operation = candidates.get(i);
            knownOrder = knownOrder && operationsPerDay.get(date(operation)) == 1;
            var stage = resolved.get(operation.getId());
            results.add(matchOne(operation, stage, knownOrder ? i + 1 : null, possibleVisits.get(operation.getId()),
                    visitOperations, ordered, possibleVisits, visits, tests, includePrescribed));
        }
        return results;
    }

    public static List<Row> recordedPairs(List<PieceHeatTreatment> operations, List<TensileTest> tests,
                                          List<PieceStageHistory> main, List<PieceSubStageHistory> sub) {
        return match(operations, tests, main, sub, false).stream().map(Matched::row).filter(Objects::nonNull).toList();
    }

    private static List<Visit> visits(List<PieceStageHistory> main, List<PieceSubStageHistory> sub) {
        List<Visit> visits = new ArrayList<>();
        for (int i = 0; i + 1 < main.size(); i++) {
            var first = main.get(i);
            var next = main.get(i + 1);
            if (first.getStage() != PieceStage.HEAT_TREATMENT || next.getStage() != PieceStage.TENSILE
                    || !next.getChangedAt().isAfter(first.getChangedAt())) continue;
            // Moving into heat treatment records the initial substage just before the main stage event.
            var start = first.getChangedAt();
            var end = next.getChangedAt();
            var preceding = i == 0 ? start.minusSeconds(5) : main.get(i - 1).getChangedAt();
            var initial = sub.stream().filter(h -> h.getChangedAt().isAfter(preceding)
                            && !h.getChangedAt().isBefore(start.minusSeconds(5)) && h.getChangedAt().isBefore(start))
                    .reduce((a, b) -> b).map(PieceSubStageHistory::getSubStage).stream();
            var inside = sub.stream().filter(h -> !h.getChangedAt().isBefore(start) && h.getChangedAt().isBefore(end))
                    .map(PieceSubStageHistory::getSubStage);
            visits.add(new Visit(start, end, java.util.stream.Stream.concat(initial, inside)
                    .filter(stage -> stage.matches("STAGE_[1-5]")).distinct().toList()));
        }
        return visits;
    }

    private static List<Visit> possibleVisits(PieceHeatTreatment operation, List<Visit> visits, List<TensileTest> tests) {
        var candidates = visits.stream().filter(visit -> visit.covers(date(operation))).toList();
        if (candidates.size() < 2 || operation.getTensileDisposition() == null) return candidates;
        var beforeId = operation.getTensileDisposition().getTensileTest().getId();
        var entered = operation.getCreatedAt();
        if (entered == null || !entered.toLocalDate().equals(date(operation))) return candidates;
        var corroborated = candidates.stream().filter(visit -> visit.contains(entered)
                && Objects.equals(lastBefore(tests, visit.start()).map(TensileTest::getId).orElse(null), beforeId)).toList();
        return corroborated.size() == 1 ? corroborated : candidates;
    }

    private static OperationStage resolveStage(PieceHeatTreatment operation, List<Visit> possible) {
        var label = parseStage(operation.getTreatmentStage());
        if (possible.size() != 1) return label;
        var stages = possible.get(0).stages();
        if (stages.isEmpty()) return label;
        if (stages.size() == 1) {
            var historyStage = parseStage(stages.get(0));
            if (isEarlierStage(operation.getTreatmentStage())) return null;
            return label == null || label == historyStage ? historyStage : null;
        }
        return null;
    }

    private static Matched matchOne(PieceHeatTreatment operation, OperationStage stage, Integer round, List<Visit> possible,
                                    Map<Visit, List<PieceHeatTreatment>> assigned, List<PieceHeatTreatment> operations,
                                    Map<UUID, List<Visit>> memberships, List<Visit> visits, List<TensileTest> tests,
                                    boolean includePrescribed) {
        if (possible.isEmpty()) return new Matched(operation, stage, null, Exclusion.NO_RETURN);
        if (possible.size() != 1) return new Matched(operation, stage, null, Exclusion.AMBIGUOUS_ORDER);
        var visit = possible.get(0);
        if (assigned.get(visit).size() > 1 || visit.stages().size() > 1) {
            return new Matched(operation, stage, null, Exclusion.INTERVENING_OPERATION);
        }
        if (stage == null) return new Matched(operation, null, null, Exclusion.INCONSISTENT_STAGE);

        var before = lastBefore(tests, visit.start()).orElse(null);
        var after = tests.stream().filter(test -> !test.getCreatedAt().isBefore(visit.end())).findFirst().orElse(null);
        if (before == null || after == null) return new Matched(operation, stage, null, Exclusion.NO_TEST_PAIR);

        var prescribed = operation.getTensileDisposition();
        if ((prescribed != null && (!prescribed.getTensileTest().getId().equals(before.getId())
                || prescribed.getDispositionDate() == null
                || prescribed.getDispositionDate().isBefore(before.getCreatedAt().toLocalDate())
                || prescribed.getDispositionDate().isAfter(date(operation))))
                || before.getTestIndex() >= after.getTestIndex()
                || tests.stream().anyMatch(t -> t.getCreatedAt().equals(before.getCreatedAt()) && t != before
                        || t.getCreatedAt().equals(after.getCreatedAt()) && t != after
                        || !t.getCreatedAt().isBefore(visit.start()) && t.getCreatedAt().isBefore(visit.end()))) {
            return new Matched(operation, stage, null, Exclusion.AMBIGUOUS_ORDER);
        }
        if (visits.stream().anyMatch(other -> other != visit
                && overlaps(other, before.getCreatedAt(), after.getCreatedAt()))
                || operations.stream().anyMatch(other -> other != operation
                && mayIntervene(other, before.getCreatedAt(), after.getCreatedAt(), memberships.get(other.getId())))) {
            return new Matched(operation, stage, null, Exclusion.INTERVENING_OPERATION);
        }

        var batch = operation.getBatch();
        BigDecimal actual = batch.getDurationHours();
        BigDecimal requested = prescribed == null ? null : prescribed.getDurationHours();
        BigDecimal hours = actual == null && includePrescribed ? requested : actual;
        if (hours == null || hours.signum() <= 0) return new Matched(operation, stage, null, Exclusion.INVALID_DURATION);

        Map<Metric, Measure> measurements = measure(before, after, hours);
        if (measurements.isEmpty()) return new Matched(operation, stage, null, Exclusion.MISSING_MEASUREMENT);
        var piece = operation.getPiece();
        var def = piece.getPieceDefinition();
        var responsible = prescribed == null ? null : prescribed.getResponsibleUser();
        String reviewer = responsible == null ? before.getReviewedBy() : responsible.getFullName();
        if (responsible != null && (reviewer == null || reviewer.isBlank())) reviewer = responsible.getUsername();
        return new Matched(operation, stage, new Row(operation.getId(), piece.getId(), def.getProject().getCode(),
                def.getPieceName(), piece.getPieceNumber(), piece.getArchivedAt() != null, date(operation), batch.getBatchCode(),
                stage, isAging(operation) ? OperationKind.AGING : OperationKind.STAGED, round, hours,
                actual == null ? DurationSource.PRESCRIBED : DurationSource.RECORDED, actual, requested,
                batch.getTemperatureC(), prescribed == null ? null : prescribed.getTemperatureC(), batch.getFurnaceSize(),
                operation.getCreatedBy(), reviewer, info(before), info(after), measurements, null), null);
    }

    private static boolean mayIntervene(PieceHeatTreatment operation, LocalDateTime before, LocalDateTime after,
                                        List<Visit> possible) {
        if (date(operation).isBefore(before.toLocalDate()) || date(operation).isAfter(after.toLocalDate())) return false;
        // A uniquely identified different recorded visit can resolve a shared date. Unknown operations remain blockers.
        return possible.size() != 1 || overlaps(possible.get(0), before, after);
    }

    private static boolean overlaps(Visit visit, LocalDateTime from, LocalDateTime to) {
        return visit.end().isAfter(from) && visit.start().isBefore(to);
    }

    private static Optional<TensileTest> lastBefore(List<TensileTest> tests, LocalDateTime start) {
        return tests.stream().filter(t -> t.getCreatedAt().isBefore(start)).reduce((left, right) -> right);
    }

    public static boolean isAging(PieceHeatTreatment operation) {
        return operation.getTensileDisposition() != null
                && operation.getTensileDisposition().getNextStage() == TensileNextStage.AGING;
    }

    static OperationStage parseStage(String stage) {
        if (stage == null) return null;
        return switch (normalizedStage(stage)) {
            case "stage3", "مرحلهسوم", "سوم", "مرحله3", "مرحله۳", "مرحله٣", "3", "۳", "٣" -> OperationStage.STAGE_3;
            case "stage4", "مرحلهچهارم", "چهارم", "مرحله4", "مرحله۴", "مرحله٤", "4", "۴", "٤" -> OperationStage.STAGE_4;
            case "stage5", "مرحلهپنجم", "پنجم", "مرحله5", "مرحله۵", "مرحله٥", "5", "۵", "٥" -> OperationStage.STAGE_5;
            default -> null;
        };
    }

    private static boolean isEarlierStage(String stage) {
        return switch (normalizedStage(stage)) {
            case "stage1", "stage2", "مرحلهیک", "مرحلهدوم", "مرحلهنخست", "مرحله2", "مرحله1",
                    "مرحله۱", "مرحله۲", "مرحله١", "مرحله٢", "اول", "دوم",
                    "مرحلهاول", "1", "2", "۱", "۲", "١", "٢" -> true;
            default -> false;
        };
    }

    private static String normalizedStage(String stage) {
        return stage == null ? "" : Normalizer.normalize(stage, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                .replace('ي', 'ی').replace('ك', 'ک').replace('ۀ', 'ه').replaceAll("[\\s_\\-\\u200c]+", "");
    }

    static LocalDate date(PieceHeatTreatment operation) {
        return operation.getBatch().getTreatmentDate();
    }

    private static TestInfo info(TensileTest test) {
        return new TestInfo(test.getId(), test.getTestIndex(), test.getCreatedBy());
    }

    private static Map<Metric, Measure> measure(TensileTest before, TensileTest after, BigDecimal hours) {
        Map<Metric, Measure> measures = new EnumMap<>(Metric.class);
        for (var metric : Metric.values()) {
            var first = values(before, metric);
            var second = values(after, metric);
            if (first.isEmpty() || second.isEmpty()) continue;
            var a = mean(first);
            var b = mean(second);
            var delta = b.subtract(a);
            measures.put(metric, new Measure(a, b, delta, delta.divide(hours, DECIMALS), first.size(), second.size()));
        }
        return measures;
    }

    private static List<BigDecimal> values(TensileTest test, Metric metric) {
        return test.getSamples().stream().map(sample -> switch (metric) {
            case YS -> sample.getYs();
            case UTS -> sample.getUts();
            case EL -> sample.getEl();
            case Q -> {
                var evaluation = TensileQualityIndex.evaluate(sample.getEl(), sample.getYs());
                yield evaluation == null ? null : evaluation.q();
            }
        }).filter(Objects::nonNull).toList();
    }

    static BigDecimal mean(List<BigDecimal> values) {
        return values.stream().reduce(BigDecimal.ZERO, BigDecimal::add)
                .divide(BigDecimal.valueOf(values.size()), DECIMALS);
    }
}
