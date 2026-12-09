package com.factory.productmanager.watch;

import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.*;
import com.factory.productmanager.service.StageCorrectionPolicy;
import com.factory.productmanager.service.TensileQualityIndex;
import com.factory.productmanager.service.TensileTestService;
import com.factory.productmanager.service.aging.AgingPairs;
import com.factory.productmanager.service.aging.AgingAnalysisService;
import com.factory.productmanager.model.dto.AgingAnalysisDto.Metric;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.*;
import java.util.*;

import static com.factory.productmanager.watch.WatchCatalog.*;
import static com.factory.productmanager.watch.WatchModel.*;
import static com.factory.productmanager.watch.WatchRuleEngine.*;

@Component
@RequiredArgsConstructor
class WatchFacts {
    private final EntityManager em;
    private final Clock clock;
    private final StageCorrectionPolicy stages;
    private final PieceStageHistoryRepository stageHistory;
    private final PieceSubStageHistoryRepository subHistory;
    private final TensileTestRepository tensile;
    private final PieceHeatTreatmentRepository heat;
    private final PieceWeldingDispatchRepository welding;
    private final RadiographyDefectRepository defects;
    private final AgingAnalysisService agingAnalysis;

    List<Frame> load(Piece piece, Set<Type> wanted, List<Changes> changes, Instant quietSince, Instant now) {
        UUID id = piece.getId();
        Map<Type, List<Value>> facts = new EnumMap<>(Type.class);
        Set<Domain> domains = EnumSet.noneOf(Domain.class);
        for (Changes change : changes) {
            domains.add(WatchImpact.domain(change));
            events(facts, change, id);
        }
        for (Changes c : changes) {
            if (!c.entity().equals("TensileTestSample")) continue;
            boolean parentChanged = changes.stream().anyMatch(parent -> parent.entity().equals("TensileTest")
                    && parent.entityId().equals(c.value("tensileTest")) && parent.operation() != Operation.UPDATE);
            if (!parentChanged) changed(facts, Type.TENSILE_UPDATED, c);
        }
        if (!changes.isEmpty()) put(facts, Type.ANY_CHANGE, Value.text(null, "تغییر ثبت شد"));
        if (facts.containsKey(Type.WELDING_COMPLETE) && facts.getOrDefault(Type.REACHED_STAGE, List.of()).stream()
                .anyMatch(value -> "RADIOGRAPHY".equals(value.after()))) {
            put(facts, Type.WELDING_RT, Value.text("WELDING", "RADIOGRAPHY"));
        }


        String stage = piece.getCurrentStage().name();
        String sub = currentSubstage(piece);
        Instant stageSince = null;
        List<PieceStageHistory> main = List.of();
        if (wants(wanted, Type.STAGE_HOURS, Type.RELATED_AGING_HOURS, Type.UNUSUAL_INCREASE)) {
            main = stageHistory.findByPiece_IdInOrderByChangedAtAsc(List.of(id));
            if (!main.isEmpty()) {
                PieceStageHistory recent = main.get(main.size() - 1);
                if (recent.getStage() == piece.getCurrentStage()) stageSince = instant(recent.getChangedAt());
            } else if (piece.getCurrentStage() == PieceStage.NOT_STARTED) {
                stageSince = instant(piece.getCreatedAt());
            }
        }
        if (!changes.isEmpty() && wants(wanted, Type.STAGE_IS, Type.SUBSTAGE_IS, Type.STAGE_HOURS)) {
            if (main.isEmpty()) main = stageHistory.findByPiece_IdInOrderByChangedAtAsc(List.of(id));
            if (main.stream().anyMatch(entry -> instant(entry.getChangedAt()).isAfter(now))) {
                var historical = main.stream().filter(entry -> !instant(entry.getChangedAt()).isAfter(now))
                        .reduce((a, b) -> b).orElse(null);
                if (historical != null) {
                    stage = historical.getStage().name();
                    stageSince = instant(historical.getChangedAt());
                    if (wanted.contains(Type.SUBSTAGE_IS)) {
                        String observedStage = stage;
                        sub = subHistory.findByPiece_IdInOrderByChangedAtAsc(List.of(id)).stream()
                                .filter(entry -> entry.getKind().name().equals(observedStage)
                                        && !instant(entry.getChangedAt()).isAfter(now))
                                .reduce((a, b) -> b).map(entry -> observedStage + "." + entry.getSubStage()).orElse(null);
                    }
                }
            }
        }
        for (Changes change : changes) {
            if (change.entity().equals("Piece") && change.changed("currentStage") && change.after().containsKey("currentStage")) {
                stage = change.after().get("currentStage");
                sub = substage(change.after());
                stageSince = now;
            } else if (change.entity().equals("Piece") && substageChanged(change)) {
                sub = substage(change.after());
            }
        }
        put(facts, Type.STAGE_IS, Value.text(null, stage));
        if (sub != null) put(facts, Type.SUBSTAGE_IS, Value.text(null, sub));
        if (wanted.contains(Type.WELDING_COUNT)) number(facts, Type.WELDING_COUNT,
                welding.findByPieceIdOrderBySentAtDesc(id).stream().filter(w -> w.getCancelledAt() == null).count());
        if (wanted.contains(Type.DEFECT_COUNT)) number(facts, Type.DEFECT_COUNT,
                defects.findByPieceIdOrderByCreatedAtAsc(id).size());

        List<PieceHeatTreatment> operations = List.of();
        if (wants(wanted, Type.AGING_CREATED, Type.FURNACE_SIZE, Type.HEAT_COUNT, Type.AGING_COUNT, Type.AGING_HOURS,
                Type.TOTAL_AGING_HOURS, Type.RELATED_AGING_HOURS, Type.UNUSUAL_INCREASE)) {
            operations = heat.findByPieceIdOrderByCreatedAtDesc(id);
            heatFacts(facts, operations, changes);
        }
        List<Map<Type, List<Value>>> samples = List.of(Map.of());
        if (wants(wanted, Type.TENSILE_COUNT, Type.MINIMUMS_MET, Type.TENSILE_VALUE, Type.TENSILE_DELTA, Type.RELATED_AGING_HOURS, Type.UNUSUAL_INCREASE)) {
            var tests = tensile.findByPieceIdOrderByTestIndexAsc(id);
            number(facts, Type.TENSILE_COUNT, tests.size());
            if (!tests.isEmpty()) {
                TensileTest latest = applicableTest(tests, changes);
                if (TensileTestService.meetsDefinedMinimums(latest)) {
                    put(facts, Type.MINIMUMS_MET, Value.text(null, "الزامات برقرار است"));
                }
                samples = tensileValues(latest, tests, changes);
                if (wants(wanted, Type.RELATED_AGING_HOURS, Type.UNUSUAL_INCREASE) && !operations.isEmpty()) {
                    samples = pairedSamples(samples, operations, tests, main, latest, changes, wanted.contains(Type.UNUSUAL_INCREASE));
                }
            }
        }
        if (wants(wanted, Type.ELEMENT, Type.ELEMENT_DELTA)) chemistry(facts, id, changes);
        List<Frame> frames = new ArrayList<>();
        for (Map<Type, List<Value>> sample : samples) {
            frames.add(new Frame(facts, sample, stage, stageSince, quietSince, now, domains));
        }
        return frames;
    }

    private boolean wants(Set<Type> types, Type... choices) {
        return Arrays.stream(choices).anyMatch(types::contains);
    }

    private void events(Map<Type, List<Value>> f, Changes c, UUID pieceId) {
        switch (c.entity()) {
            case "Piece" -> pieceEvents(f, c);
            case "PieceDefinition", "Project" -> {
                if (c.operation() == Operation.UPDATE) changed(f, Type.BASE_CHANGED, c);
            }
            case "TensileTest" -> {
                operation(f, c, Type.TENSILE_CREATED, Type.TENSILE_UPDATED, Type.TENSILE_DELETED);
                transition(f, c, "status", "APPROVED", Type.TENSILE_APPROVED);
            }
            case "TensileTestDisposition" -> {
                if (c.operation() != Operation.DELETE) changed(f, Type.DISPOSITION, c);
                transition(f, c, "nextStage", "NEXT_TENSILE", Type.NEXT_TENSILE);
                if (c.operation() == Operation.UPDATE && c.changed("responsibleUser")) {
                    changed(f, Type.RESPONSIBLE, c);
                }
            }
            case "PieceHeatTreatment" -> operation(f, c, Type.HEAT_CREATED, Type.HEAT_UPDATED, Type.HEAT_DELETED);
            case "HeatTreatmentBatch" -> {
                if (c.operation() == Operation.UPDATE) changed(f, Type.HEAT_UPDATED, c);
            }
            case "RadiographyReport" -> {
                if (c.operation() == Operation.INSERT) changed(f, Type.RT_RESULT, c);
            }
            case "RadiographyDefect" -> {
                operation(f, c, Type.DEFECT_CREATED, Type.DEFECT_UPDATED, Type.DEFECT_DELETED);
                if (c.operation() == Operation.INSERT && c.value("defectType") != null
                        && !"FREE_TEXT".equals(c.value("entryMode"))) {
                    put(f, Type.DEFECT_TYPE, Value.text(null, c.value("defectType")));
                }
            }
            case "RadiographyWorkflowEvent" -> workflow(f, c);
            case "PieceWeldingDispatch" -> {
                if (c.operation() == Operation.INSERT) changed(f, Type.WELDING_SENT, c);
                if (c.operation() == Operation.UPDATE) {
                    if (c.changed("cancelledAt") && c.value("cancelledAt") != null) {
                        changed(f, Type.WELDING_CANCELLED, c);
                    } else if (c.changed("processCompleted") && "true".equals(c.value("processCompleted"))) {
                        changed(f, Type.WELDING_COMPLETE, c);
                    } else if (c.changed("notes") || c.changed("defectType") || c.changed("defectTypeCustom") || c.changed("defects")) {
                        changed(f, Type.WELDING_UPDATED, c);
                    }
                }
            }
            case "SpectrometryTest" -> {
                if (c.operation() != Operation.UPDATE || !c.changed("piece")) {
                    operation(f, c, Type.CHEMISTRY_CREATED, Type.CHEMISTRY_UPDATED, Type.CHEMISTRY_DELETED);
                } else {
                    changed(f, Type.CHEMISTRY_UPDATED, c);
                    if (pieceId.toString().equals(c.before().get("piece"))) changed(f, Type.CHEMISTRY_DELETED, c);
                }
            }
            default -> { }
        }
    }

    private void pieceEvents(Map<Type, List<Value>> f, Changes c) {
        if (c.operation() != Operation.UPDATE) return;
        String old = c.before().get("currentStage");
        String next = c.after().get("currentStage");
        if (next != null && !Objects.equals(old, next)) {
            put(f, Type.STAGE_CHANGED, Value.text(old, next));
            put(f, Type.REACHED_STAGE, Value.text(old, next));
            if (old != null && stages.isEarlier(PieceStage.valueOf(old), PieceStage.valueOf(next))) {
                put(f, Type.RETURNED, Value.text(old, next));
            }
            if ("SCRAPPED".equals(next)) put(f, Type.SCRAPPED, Value.text(old, next));
            if ("TENSILE".equals(old) && "HEAT_TREATMENT".equals(next)
                    && Set.of("STAGE_3", "STAGE_4", "STAGE_5").contains(c.after().getOrDefault("heatTreatmentSubStage", ""))) {
                put(f, Type.SENT_AGING, Value.text(old, next));
            }
        }
        if (substageChanged(c)) {
            put(f, Type.SUBSTAGE_CHANGED, Value.text(substage(c.before()), substage(c.after())));
            if (substage(c.after()) != null) put(f, Type.REACHED_SUBSTAGE, Value.text(substage(c.before()), substage(c.after())));
        }
        if (c.changed("archivedAt") && c.value("archivedAt") != null) changed(f, Type.ARCHIVED, c);
        if (List.of("pieceDefinition","pieceNumber","description").stream().anyMatch(c::changed)) {
            changeFields(f, Type.BASE_CHANGED, c, List.of("pieceDefinition","pieceNumber","description"));
        }
    }

    private boolean substageChanged(Changes change) {
        return !Objects.equals(substage(change.before()), substage(change.after()));
    }

    private String substage(Map<String, String> state) {
        return switch (state.getOrDefault("currentStage", "")) {
            case "RADIOGRAPHY" -> "RADIOGRAPHY." + state.getOrDefault("radiographySubStage", RadiographySubStage.SHOT.name());
            case "HEAT_TREATMENT" -> "HEAT_TREATMENT." + state.getOrDefault("heatTreatmentSubStage", HeatTreatmentSubStage.AWAITING_OPERATIONS.name());
            case "ROUGH_MACHINING" -> "ROUGH_MACHINING." + state.getOrDefault("roughMachiningSubStage", RoughMachiningSubStage.DEBURRING.name());
            default -> null;
        };
    }

    private String currentSubstage(Piece piece) {
        var target = stages.current(piece);
        Enum<?> sub = switch (target.stage()) {
            case RADIOGRAPHY -> target.radiographySubStage();
            case HEAT_TREATMENT -> target.heatTreatmentSubStage();
            case ROUGH_MACHINING -> target.roughMachiningSubStage();
            default -> null;
        };
        return sub == null ? null : target.stage().name() + "." + sub.name();
    }

    private void workflow(Map<Type, List<Value>> f, Changes change) {
        if (change.operation() != Operation.INSERT || change.value("action") == null) return;
        Type type = switch (change.value("action")) {
            case "RADIOGRAPHY_REPORT_ISSUED" -> Type.RT_INTERPRETATION;
            case "RADIOGRAPHY_INTERPRETER_APPROVED" -> Type.RT_INTERPRETATION_APPROVED;
            case "RADIOGRAPHY_MANAGER_APPROVED" -> Type.RT_APPROVED;
            case "RADIOGRAPHY_INTERPRETER_REASSIGNED" -> Type.INTERPRETER_CHANGED;
            default -> null;
        };
        if (type != null) put(f, type, Value.text(null, type.label));
    }

    private void heatFacts(Map<Type, List<Value>> f, List<PieceHeatTreatment> rows, List<Changes> changes) {
        List<PieceHeatTreatment> aging = rows.stream().filter(AgingPairs::isAging).toList();
        number(f, Type.HEAT_COUNT, rows.size());
        number(f, Type.AGING_COUNT, aging.size());
        var hours = aging.stream().map(row -> row.getBatch().getDurationHours()).toList();
        if (hours.stream().allMatch(Objects::nonNull)) {
            addNumber(f, Type.TOTAL_AGING_HOURS, null, hours.stream().reduce(BigDecimal.ZERO, BigDecimal::add), null);
        }
        if (!hours.isEmpty()) addNumber(f, Type.AGING_HOURS, null, hours.get(0), null);
        for (PieceHeatTreatment row : rows) {
            boolean created = changes.stream().anyMatch(c -> c.entity().equals("PieceHeatTreatment")
                    && c.operation() == Operation.INSERT && c.entityId().equals(row.getId().toString()));
            if (!created) continue;
            if (AgingPairs.isAging(row)) {
                put(f, Type.AGING_CREATED, Value.text(null, text(row.getBatch().getDurationHours())));
            }
            FurnaceSize furnace = row.getBatch().getFurnaceSize();
            if (furnace != null) put(f, Type.FURNACE_SIZE, new Value(furnace.name(), null, null, furnace.getLabel()));
        }
    }

    private TensileTest applicableTest(List<TensileTest> tests, List<Changes> changes) {
        for (int i = tests.size() - 1; i >= 0; i--) {
            TensileTest test = tests.get(i);
            String key = test.getId().toString();
            if (changes.stream().anyMatch(c -> c.operation() != Operation.DELETE
                    && (c.entity().equals("TensileTest") && key.equals(c.entityId()) && c.operation() == Operation.INSERT
                    || c.entity().equals("TensileTestSample") && key.equals(c.value("tensileTest"))))) return test;
        }
        return tests.get(tests.size() - 1);
    }

    private List<Map<Type, List<Value>>> tensileValues(TensileTest test, List<TensileTest> tests, List<Changes> changes) {
        TensileTest previous = tests.stream().filter(row -> row.getTestIndex() < test.getTestIndex())
                .reduce((a,b) -> b).orElse(null);
        List<Map<Type, List<Value>>> frames = new ArrayList<>();
        for (TensileTestSample sample : test.getSamples()) {
            var frame = new EnumMap<Type, List<Value>>(Type.class);
            var change = changes.stream().filter(c -> c.entity().equals("TensileTestSample")
                    && c.operation() != Operation.DELETE && c.entityId().equals(sample.getId().toString()))
                    .reduce((a,b) -> b).orElse(null);
            List<TensileTestSample> comparable = previous == null ? List.of() : previous.getSamples().stream()
                    .filter(old -> sample.getSampleLabel() != null && sample.getSampleLabel().equals(old.getSampleLabel())
                            || test.getSamples().size() == 1 && previous.getSamples().size() == 1).toList();
            for (String metric : METRICS) {
                BigDecimal value = change == null ? metric(sample, metric) : metric(change.after(), metric);
                BigDecimal oldValue = change == null ? null : metric(change.before(), metric);
                addNumber(frame, Type.TENSILE_VALUE, metric, value, oldValue);
                if (change != null && comparable.size() == 1) {
                    addDelta(frame, Type.TENSILE_DELTA, metric, metric(comparable.get(0), metric), value);
                }
            }
            frames.add(frame);
        }
        return frames.isEmpty() ? List.of(Map.of()) : frames;
    }

    private List<Map<Type, List<Value>>> pairedSamples(List<Map<Type, List<Value>>> samples,
            List<PieceHeatTreatment> operations, List<TensileTest> tests, List<PieceStageHistory> history,
            TensileTest latest, List<Changes> changes, boolean unusual) {
        List<Map<Type, List<Value>>> frames = new ArrayList<>(samples);
        var sorted = tests.stream().sorted(Comparator.comparing(TensileTest::getCreatedAt)).toList();
        var sub = subHistory.findByPiece_IdInOrderByChangedAtAsc(List.of(latest.getPiece().getId()));
        boolean newMeasurements = changes.stream().anyMatch(c -> c.entity().equals("TensileTestSample")
                && c.operation() != Operation.DELETE && latest.getId().toString().equals(c.value("tensileTest")));
        for (var pair : AgingPairs.recordedPairs(operations, sorted, history, sub)) {
            if (!pair.afterTest().id().equals(latest.getId())) continue;
            List<Value> unusualValues = new ArrayList<>();
            if (unusual && newMeasurements) {
                for (Metric metric : List.of(Metric.YS, Metric.UTS, Metric.EL)) {
                    var value = pair.measures().get(metric);
                    if (value != null && value.delta().signum() > 0) {
                        agingAnalysis.unusualIncrease(pair, metric).ifPresent(measured ->
                                unusualValues.add(Value.number(metric.name(), measured.delta(), text(measured.before()), text(measured.after()))));
                    }
                }
            }
            for (Map<Type, List<Value>> sample : samples) {
                var frame = new EnumMap<Type, List<Value>>(Type.class);
                frame.putAll(sample);
                frame.remove(Type.TENSILE_DELTA);
                frame.put(Type.UNUSUAL_INCREASE, unusualValues);
                addNumber(frame, Type.RELATED_AGING_HOURS, null, pair.recordedHours(), null);
                if (newMeasurements) pair.measures().forEach((metric, value) ->
                        addDelta(frame, Type.TENSILE_DELTA, metric.name(), value.before(), value.after()));
                frames.add(frame);
            }
        }
        return frames;
    }

    private void chemistry(Map<Type, List<Value>> f, UUID piece, List<Changes> changes) {
        var rows = em.createQuery("""
                select t from SpectrometryTest t where t.piece.id=:id order by t.testDate desc, t.createdAt desc, t.id desc
                """, SpectrometryTest.class).setParameter("id", piece).getResultList();
        Changes change = changes.stream().filter(c -> c.entity().equals("SpectrometryTest")
                && c.operation() != Operation.DELETE && piece.toString().equals(c.after().get("piece")))
                .reduce((a,b) -> b).orElse(null);
        if (change == null) {
            if (!rows.isEmpty()) ELEMENTS.forEach(element -> addNumber(f, Type.ELEMENT, element, element(rows.get(0), element), null));
            return;
        }
        LocalDate date = LocalDate.parse(change.value("testDate"));
        List<SpectrometryTest> previous = rows.stream().filter(t -> t.getTestDate().isBefore(date)).toList();
        SpectrometryTest prior = previous.isEmpty() ? null : previous.get(0);
        boolean ambiguous = (previous.size() > 1 && previous.get(1).getTestDate().equals(prior.getTestDate()))
                || rows.stream().anyMatch(t -> t.getTestDate().equals(date) && !t.getId().toString().equals(change.entityId()));
        for (String metric : ELEMENTS) {
            BigDecimal after = from(change.after().get(metric));
            addNumber(f, Type.ELEMENT, metric, after, from(change.before().get(metric)));
            if (prior != null && !ambiguous) addDelta(f, Type.ELEMENT_DELTA, metric, element(prior, metric), after);
        }
    }

    private BigDecimal element(SpectrometryTest test, String key) {
        return switch (key) {
            case "al" -> test.getAl(); case "si" -> test.getSi(); case "mg" -> test.getMg(); case "cu" -> test.getCu();
            case "fe" -> test.getFe(); case "mn" -> test.getMn(); case "zn" -> test.getZn(); case "ti" -> test.getTi();
            default -> null;
        };
    }

    private BigDecimal metric(TensileTestSample sample, String key) {
        return switch (key) {
            case "UTS" -> sample.getUts(); case "YS" -> sample.getYs(); case "EL" -> sample.getEl();
            case "Q" -> q(sample.getEl(), sample.getYs());
            default -> null;
        };
    }

    private BigDecimal metric(Map<String,String> sample, String key) {
        return key.equals("Q") ? q(from(sample.get("el")), from(sample.get("ys")))
                : from(sample.get(key.toLowerCase(Locale.ROOT)));
    }

    private BigDecimal q(BigDecimal el, BigDecimal ys) {
        var evaluation = TensileQualityIndex.evaluate(el, ys);
        return evaluation == null ? null : evaluation.q();
    }

    private BigDecimal from(String value) { return value == null ? null : new BigDecimal(value); }

    private Instant instant(LocalDateTime value) { return value == null ? null : value.atZone(clock.getZone()).toInstant(); }

    private void transition(Map<Type,List<Value>> facts, Changes change, String key, String target, Type type) {
        if (change.changed(key) && target.equals(change.after().get(key))) {
            put(facts, type, Value.text(change.before().get(key), target));
        }
    }

    private void operation(Map<Type,List<Value>> facts, Changes change, Type inserted, Type updated, Type deleted) {
        changed(facts, switch(change.operation()) { case INSERT -> inserted; case UPDATE -> updated; case DELETE -> deleted; }, change);
    }

    private void changed(Map<Type,List<Value>> facts, Type type, Changes change) {
        Set<String> keys = new TreeSet<>(change.before().keySet());
        keys.addAll(change.after().keySet());
        keys.removeIf(key -> !change.changed(key));
        changeFields(facts, type, change, keys);
    }

    private void changeFields(Map<Type,List<Value>> facts, Type type, Changes change, Collection<String> keys) {
        List<String> old = new ArrayList<>();
        List<String> current = new ArrayList<>();
        for (String key : keys) {
            if (change.before().containsKey(key)) old.add(key + ": " + change.before().get(key));
            if (change.after().containsKey(key)) current.add(key + ": " + change.after().get(key));
        }
        put(facts, type, Value.text(old.isEmpty() ? null : String.join("، ", old),
                current.isEmpty() ? null : String.join("، ", current)));
    }

    private void addDelta(Map<Type,List<Value>> f, Type type, String key, BigDecimal before, BigDecimal after) {
        if (before != null && after != null) put(f, type, Value.number(key, after.subtract(before), text(before), text(after)));
    }

    private void addNumber(Map<Type,List<Value>> f, Type type, String key, BigDecimal value, BigDecimal before) {
        if (value != null) put(f, type, Value.number(key, value, text(before), text(value)));
    }

    private void number(Map<Type,List<Value>> f, Type type, long value) { addNumber(f, type, null, BigDecimal.valueOf(value), null); }
    private String text(BigDecimal value) { return value == null ? null : value.stripTrailingZeros().toPlainString(); }
    private void put(Map<Type,List<Value>> f, Type type, Value value) {
        f.computeIfAbsent(type, ignored -> new ArrayList<>()).add(value);
    }
}
