package com.factory.productmanager.service;

import com.factory.productmanager.exception.DuplicateResourceException;
import com.factory.productmanager.exception.ResourceNotFoundException;
import com.factory.productmanager.model.dto.Effectiveness.*;
import com.factory.productmanager.model.dto.PageResponse;
import com.factory.productmanager.model.dto.ProductionLineChangeDto.*;
import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.ProductionLineChangeRepository;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class EffectivenessService {
    private final ProductionLineChangeRepository changes;
    private final ProductionLineChangeService history;
    private final EntityManager em;
    private final ObjectMapper json;

    public PageResponse<Entry> index(String query, int page) {
        var rows = changes.searchEvaluations(query.strip(), PageRequest.of(Math.max(0, page), 25));
        return PageResponse.from(rows, c -> {
            var project = c.getPiece().getPieceDefinition().getProject();
            var last = review(c);
            return new Entry(project.getId(), project.getCode(), history.toRow(c),
                    last == null ? null : last.decision());
        });
    }

    private Review review(ProductionLineChange c) {
        return c.getEvaluationReview() == null ? null : json.readValue(c.getEvaluationReview(), Review.class);
    }

    private ProductionLineChange find(UUID project, UUID id) {
        return changes.findByIdAndPiece_PieceDefinition_Project_Id(id, project)
                .orElseThrow(() -> new ResourceNotFoundException("تغییر در پروژه پیدا نشد"));
    }

    @Transactional
    public Review decide(UUID project, UUID id, Verdict input, String actor) {
        var c = find(project, id);
        var report = compare(c, null, null, null, false);
        if (c.getVersion() != input.version() || !report.snapshot().equals(input.snapshot())) {
            throw new DuplicateResourceException("داده‌های مقایسه تغییر کرده‌اند. گزارش را دوباره باز کنید.");
        }
        if ((report.before().isEmpty() || report.after().isEmpty())
                && input.decision() != Decision.CONTINUE && input.decision() != Decision.UNCERTAIN) {
            throw new IllegalArgumentException("برای نتیجه‌گیری هر دو گروه باید قطعه داشته باشند");
        }
        var decision = new Review(input.decision(), input.note().strip(), actor, LocalDate.now(), report.snapshot());
        c.setEvaluationReview(json.writeValueAsString(decision));
        changes.saveAndFlush(c);
        return decision;
    }

    public Report report(UUID project, UUID id, Integer count, Integer days, List<Integer> numbers, boolean match) {
        return compare(find(project, id), count, days, numbers, match);
    }

    private Report compare(ProductionLineChange c, Integer count, Integer days, List<Integer> numbers, boolean match) {
        Row row = history.toRow(c);
        Basis basis = row.plan() == null ? Basis.CASTING : row.plan().basis();
        int limit = count != null ? count : row.plan() == null ? 30 : row.plan().sample();
        if ((days != null && (numbers != null || count != null || match))
                || (numbers != null && (count != null || match))) {
            throw new IllegalArgumentException("فقط یک روش مقایسه را انتخاب کنید");
        }
        if (limit < 1 || limit > 300 || days != null && (days < 1 || days > 3650)
                || numbers != null && (numbers.isEmpty() || numbers.size() > 600)) {
            throw new IllegalArgumentException("اندازه گروه یا بازه معتبر نیست");
        }
        var definition = c.getPiece().getPieceDefinition();
        var source = candidates(definition.getId(), basis);
        var before = new ArrayList<Candidate>();
        var after = new ArrayList<Candidate>();
        int missing = 0;
        var today = LocalDate.now();
        for (var p : source) {
            var date = p.date();
            if (date == null) { missing++; continue; }
            if (date.isAfter(today) || row.endDate() != null && date.isAfter(row.endDate())) continue;
            long delta = ChronoUnit.DAYS.between(row.startDate(), date);
            if (days != null && (delta < -days || delta >= days)) continue;
            if (numbers != null && !numbers.contains(p.number())) continue;
            boolean earlier = delta < 0 || delta == 0 && p.number() < row.pieceNumber();
            (earlier ? before : after).add(p);
        }
        var order = Comparator.comparing(Candidate::date).thenComparing(Candidate::number);
        before.sort(order);
        after.sort(order);
        if (numbers != null || days != null) {
            if (before.size() > 300 || after.size() > 300) {
                throw new IllegalArgumentException("بازه را به حداکثر ۳۰۰ قطعه در هر گروه محدود کنید");
            }
            if (numbers != null && new HashSet<>(numbers).size() != before.size() + after.size()) {
                throw new IllegalArgumentException("برخی شماره‌ها خارج از ردیف یا بازهٔ تغییرند یا تاریخ فرایند ندارند");
            }
        } else if (match) {
            // One-to-one pairing keeps the same melt distribution even when the two sides are truncated.
            Map<String, Deque<Candidate>> available = new HashMap<>();
            for (var p : after) {
                if (p.melt() != null) available.computeIfAbsent(p.melt(), k -> new ArrayDeque<>()).add(p);
            }
            var pairs = new ArrayList<Candidate>();
            after.clear();
            for (int i = before.size() - 1; i >= 0 && pairs.size() < limit; i--) {
                var p = before.get(i);
                var queue = available.get(p.melt());
                if (queue == null || queue.isEmpty()) continue;
                pairs.add(p);
                after.add(queue.removeFirst());
            }
            before.clear();
            Collections.reverse(pairs);
            before.addAll(pairs);
            after.sort(order);
        } else {
            if (before.size() > limit) before.subList(0, before.size() - limit).clear();
            if (after.size() > limit) after.subList(limit, after.size()).clear();
        }

        var group = Stream.concat(before.stream(), after.stream()).toList();
        var observed = observations(group);
        var start = before.isEmpty() ? row.startDate() : before.get(0).date();
        var end = after.isEmpty() ? row.startDate() : after.get(after.size() - 1).date();
        var overlaps = em.createQuery("""
                select c.startDate, c.description from ProductionLineChange c
                where c.piece.pieceDefinition.id = :definition and c.id <> :id
                  and c.startDate <= :end and (c.endDate is null or c.endDate >= :start)
                order by c.startDate, c.id
                """, ConcurrentChange.class).setParameter("definition", definition.getId())
                .setParameter("id", row.id()).setParameter("start", start).setParameter("end", end).getResultList();
        // Exclude the optimistic version and verdict itself from the data revision.
        var data = Arrays.asList(row.pieceId(), row.startDate(), row.endDate(), row.description(),
                row.plan(), before.size(), observed, overlaps);
        String stamp = UUID.nameUUIDFromBytes(json.writeValueAsBytes(data)).toString();
        return new Report(row, definition.getProject().getCode(), observed.subList(0, before.size()),
                observed.subList(before.size(), observed.size()), missing, source.size() - missing - group.size(),
                overlaps, review(c), stamp, count == null && days == null && numbers == null && !match);
    }

    record Base(UUID id, Integer number, LocalDate date, LocalDateTime archived, PieceStage stage,
                String melt, LocalDate ready) {}
    record Candidate(Base base, LocalDate date) {
        UUID id() { return base.id(); }
        Integer number() { return base.number(); }
        String melt() { return base.melt(); }
    }
    record Process(UUID piece, LocalDate date) {}
    record Dispatch(UUID piece, LocalDateTime date) {}

    private List<Candidate> candidates(UUID definition, Basis basis) {
        var stage = basis == Basis.MACHINING ? PieceStage.ROUGH_MACHINING : PieceStage.CASTING;
        var rows = em.createQuery("""
                select p.id, p.pieceNumber,
                    coalesce(case when p.currentStage = :stage then p.processDate else sd.processDate end, case when :casting = true then mp.meltDate else null end),
                    p.archivedAt, p.currentStage, mp.number,
                    case when p.currentStage = :ready then p.processDate else rd.processDate end
                from Piece p
                left join PieceStageProcessDate sd on sd.piece=p and sd.stage=:stage
                left join PieceStageProcessDate rd on rd.piece=p and rd.stage=:ready
                left join MeltPassportPiece link on link.activePieceKey=p.id and link.piece=p
                left join link.passport mp on mp.status=:approved
                where p.pieceDefinition.id=:definition
                """,
                Base.class).setParameter("casting", stage == PieceStage.CASTING).setParameter("stage", stage).setParameter("ready", PieceStage.READY)
                .setParameter("approved", MeltPassportStatus.APPROVED)
                .setParameter("definition", definition).setMaxResults(20001).getResultList();
        if (rows.size() > 20000) throw new IllegalArgumentException("حد مجاز این گزارش ۲۰ هزار قطعه در یک ردیف است");
        Map<UUID,LocalDate> dates = new HashMap<>();
        switch (basis) {
            case CASTING, MACHINING -> rows.forEach(p -> dates.put(p.id(), p.date()));
            case WELDING -> em.createQuery("""
                    select w.piece.id, min(w.sentAt) from PieceWeldingDispatch w
                    where w.piece.pieceDefinition.id=:definition and w.cancelledAt is null group by w.piece.id
                    """, Dispatch.class).setParameter("definition", definition)
                    .getResultList().forEach(w -> dates.put(w.piece(), w.date().toLocalDate()));
            default -> em.createQuery("""
                    select h.piece.id, min(h.batch.treatmentDate) from PieceHeatTreatment h
                    where h.piece.pieceDefinition.id=:definition and h.batch.batchKind=:kind group by h.piece.id
                    """, Process.class).setParameter("definition", definition)
                    .setParameter("kind", HeatBatchKind.valueOf(basis.name())).getResultList()
                    .forEach(h -> dates.put(h.piece(), h.date()));
        }
        return rows.stream().map(p -> new Candidate(p, dates.get(p.id()))).toList();
    }

    record Line(UUID piece, UUID report, UUID line, String course, UUID defect, UUID parent,
                String type, String custom, Boolean ok) {}
    record Heat(UUID piece, String code, HeatBatchKind kind, TensileNextStage action) {}
    record Weld(UUID piece, Long count) {}
    record Sample(UUID piece, Integer index, LocalDateTime created, TensileTestStatus status,
                  BigDecimal uts, BigDecimal ys, BigDecimal el, BigDecimal hb) {}

    // Separate projections avoid multiplying samples by courses, defects or heat batches.
    private List<Observation> observations(List<Candidate> group) {
        if (group.isEmpty()) return List.of();
        var ids = group.stream().map(Candidate::id).toList();
        var lines = em.createQuery("""
                select r.piece.id, r.id, l.id, l.templateLine.courseCode, d.id, d.parentDefect.id,
                       d.defectType, d.defectTypeCustom, d.reshootOk
                from RadiographyReport r join r.lines l
                left join RadiographyDefect d on d.reportLine=l and d.piece=r.piece
                where r.piece.id in :ids and r.status='COMPLETED'
                and (nullif(trim(l.result),'') is not null or d.id is not null)
                order by l.id, d.id
                """, Line.class).setParameter("ids", ids).getResultList().stream()
                .collect(Collectors.groupingBy(Line::piece));
        var samples = em.createQuery("""
                select t.piece.id, t.testIndex, t.createdAt, t.status, s.uts, s.ys, s.el, s.hb
                from TensileTest t left join t.samples s where t.piece.id in :ids order by t.testIndex, s.sampleIndex
                """, Sample.class).setParameter("ids", ids).getResultList().stream()
                .collect(Collectors.groupingBy(Sample::piece));
        var heats = em.createQuery("""
                select h.piece.id, h.batch.batchCode, h.batch.batchKind, d.nextStage
                from PieceHeatTreatment h left join h.tensileDisposition d
                where h.piece.id in :ids order by h.batch.treatmentDate, h.id
                """, Heat.class).setParameter("ids", ids).getResultList().stream()
                .collect(Collectors.groupingBy(Heat::piece));
        var welds = em.createQuery("""
                select w.piece.id, count(w) from PieceWeldingDispatch w
                where w.piece.id in :ids and w.cancelledAt is null group by w.piece.id
                """, Weld.class).setParameter("ids", ids).getResultList().stream()
                .collect(Collectors.toMap(Weld::piece, Weld::count));
        return group.stream().map(p -> {
            var heat = heats.getOrDefault(p.id(), List.of());
            var tests = samples.getOrDefault(p.id(), List.of()).stream()
                    .filter(s -> !s.created().toLocalDate().isBefore(p.date())).toList();
            var ready = p.base().ready();
            return new Observation(p.id(), p.number(), p.date(), p.base().archived() != null, p.base().stage(),
                    p.melt(), heat.stream().map(Heat::code).toList(), inspections(lines.getOrDefault(p.id(), List.of())),
                    firstTest(tests), welds.getOrDefault(p.id(), 0L).intValue(),
                    (int) heat.stream().filter(h -> h.action() == TensileNextStage.RE_OPERATION).count(),
                    (int) heat.stream().filter(h -> h.kind() == HeatBatchKind.AGING || h.action() == TensileNextStage.AGING).count(),
                    ready == null || ready.isBefore(p.date()) ? null : ChronoUnit.DAYS.between(p.date(), ready));
        }).toList();
    }

    private static List<Inspection> inspections(List<Line> lines) {
        var grouped = lines.stream().collect(Collectors.groupingBy(Line::line, LinkedHashMap::new, Collectors.toList()));
        var result = new ArrayList<Inspection>();
        for (var course : grouped.values()) {
            var first = course.get(0);
            var defects = new ArrayList<String>();
            var reshoots = new HashSet<UUID>();
            for (var l : course) {
                if (l.defect() == null) continue;
                if (l.parent() != null) {
                    reshoots.add(l.parent());
                    continue;
                }
                if (Boolean.TRUE.equals(l.ok())) reshoots.add(l.defect());
                String type = "OTHER".equals(l.type()) ? l.custom() : l.type();
                defects.add(type == null || type.isBlank() ? "بدون نوع" : type.strip());
            }
            result.add(new Inspection(first.report(), first.line(), first.course(), defects, reshoots.size()));
        }
        return result;
    }

    private static Test firstTest(List<Sample> tests) {
        if (tests.isEmpty()) return null;
        var first = tests.stream().takeWhile(s -> s.index().equals(tests.get(0).index())).toList();
        return new Test(first.get(0).status(), mean(first, Sample::uts), mean(first, Sample::ys),
                mean(first, Sample::el), mean(first, Sample::hb));
    }

    private static BigDecimal mean(List<Sample> samples, Function<Sample, BigDecimal> value) {
        var valid = samples.stream().map(value).filter(Objects::nonNull).toList();
        return valid.isEmpty() ? null : valid.stream().reduce(BigDecimal.ZERO, BigDecimal::add)
                .divide(BigDecimal.valueOf(valid.size()), 6, RoundingMode.HALF_UP);
    }
}
