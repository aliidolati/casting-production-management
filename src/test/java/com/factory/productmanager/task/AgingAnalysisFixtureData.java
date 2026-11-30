package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.*;
import jakarta.persistence.EntityManager;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

final class AgingAnalysisFixtureData {
    private final EntityManager em;
    private final List<RecordedTime> times = new ArrayList<>();
    private final PieceDefinition definition;
    private int pieceNumber;

    private record RecordedTime(String entity, String field, UUID id, LocalDateTime value) {}

    AgingAnalysisFixtureData(EntityManager em, String projectCode, String partName) {
        this.em = em;
        var project = new Project();
        project.setCode(projectCode);
        project.setName("پروژه آزمایشی");
        em.persist(project);
        definition = new PieceDefinition();
        definition.setProject(project);
        definition.setRowNum(1);
        definition.setPieceName(partName);
        em.persist(definition);
    }

    Piece piece(boolean archived) {
        var piece = new Piece();
        piece.setPieceDefinition(definition);
        piece.setPieceNumber(++pieceNumber);
        piece.setCurrentStage(PieceStage.TENSILE);
        if (archived) piece.setArchivedAt(LocalDateTime.now());
        em.persist(piece);
        return piece;
    }

    TensileTest test(Piece piece, int index, LocalDateTime time, Integer ys, boolean prescribe, User reviewer) {
        var test = new TensileTest();
        test.setPiece(piece);
        test.setTestIndex(index);
        test.setCreatedBy(index % 2 == 0 ? "ثبت‌کننده کشش ب" : "ثبت‌کننده کشش الف");
        for (int i = 1; i <= 2; i++) {
            var sample = new TensileTestSample();
            sample.setTensileTest(test);
            sample.setSampleIndex(i);
            sample.setSampleLabel("C4-" + i);
            if (ys != null) {
                sample.setYs(BigDecimal.valueOf(ys + (i == 1 ? -2 : 2)));
                sample.setUts(BigDecimal.valueOf(ys + 65));
                sample.setEl(BigDecimal.valueOf(i == 1 ? 4.8 : 5.2));
            }
            test.getSamples().add(sample);
        }
        if (prescribe) {
            var disposition = new TensileTestDisposition();
            disposition.setTensileTest(test);
            disposition.setDispositionDate(time.toLocalDate());
            disposition.setDurationHours(new BigDecimal("2.50"));
            disposition.setTemperatureC(new BigDecimal("170"));
            disposition.setNextStage(TensileNextStage.AGING);
            disposition.setInspectionResult(TensileInspectionResult.REJECTED);
            disposition.setResponsibleUser(reviewer);
            test.setDisposition(disposition);
        }
        em.persist(test);
        times.add(new RecordedTime("TensileTest", "createdAt", test.getId(), time));
        return test;
    }

    UUID operation(Piece piece, LocalDate treatmentDate, String stage, String hours, TensileTest before,
                   FurnaceSize furnace, String suffix) {
        var batch = new HeatTreatmentBatch();
        batch.setBatchCode("HT-" + suffix + "-" + UUID.randomUUID().toString().substring(0, 8));
        batch.setTreatmentDate(treatmentDate);
        batch.setDurationHours(hours == null ? null : new BigDecimal(hours));
        batch.setTemperatureC(BigDecimal.valueOf(175));
        batch.setFurnaceSize(furnace);
        em.persist(batch);
        var operation = new PieceHeatTreatment();
        operation.setPiece(piece);
        operation.setBatch(batch);
        operation.setTreatmentStage(stage);
        operation.setTensileDisposition(before == null ? null : before.getDisposition());
        operation.setCreatedBy("ثبت‌کننده کوره");
        em.persist(operation);
        times.add(new RecordedTime("PieceHeatTreatment", "createdAt", operation.getId(), treatmentDate.atTime(12, 0)));
        return operation.getId();
    }

    void visit(Piece piece, LocalDate day, String stage, boolean returned) {
        var heat = new PieceStageHistory();
        heat.setPiece(piece);
        heat.setStage(PieceStage.HEAT_TREATMENT);
        em.persist(heat);
        times.add(new RecordedTime("PieceStageHistory", "changedAt", heat.getId(), day.atTime(9, 0)));
        var sub = new PieceSubStageHistory();
        sub.setPiece(piece);
        sub.setKind(SubStageKind.HEAT_TREATMENT);
        sub.setSubStage(stage);
        em.persist(sub);
        times.add(new RecordedTime("PieceSubStageHistory", "changedAt", sub.getId(), day.atTime(9, 0).minusNanos(100_000_000)));
        if (!returned) return;
        var tensile = new PieceStageHistory();
        tensile.setPiece(piece);
        tensile.setStage(PieceStage.TENSILE);
        em.persist(tensile);
        times.add(new RecordedTime("PieceStageHistory", "changedAt", tensile.getId(), day.atTime(15, 0)));
    }

    UUID cycle(Piece piece, LocalDate day, String stage, String hours, boolean linked, int before, int after,
               FurnaceSize furnace) {
        var previous = test(piece, 1, day.minusDays(1).atTime(12,0), before, linked, null);
        visit(piece, day, stage, true);
        var id = operation(piece, day, stage, hours, linked ? previous : null, furnace, "TEST");
        test(piece, 2, day.plusDays(1).atTime(12,0), after, false, null);
        return id;
    }

    void finish() {
        em.flush();
        for (var time : times) {
            em.createQuery("UPDATE " + time.entity() + " r SET r." + time.field() + " = :value WHERE r.id = :id")
                    .setParameter("id", time.id()).setParameter("value", time.value()).executeUpdate();
        }
        times.clear();
        em.clear();
    }
}
