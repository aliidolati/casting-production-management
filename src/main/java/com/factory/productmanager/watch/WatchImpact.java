package com.factory.productmanager.watch;

import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.*;
import static com.factory.productmanager.watch.WatchCatalog.Domain;
import static com.factory.productmanager.watch.WatchModel.Changes;

@Component
@RequiredArgsConstructor
class WatchImpact {
    private final EntityManager em;

    Map<UUID, List<Changes>> route(List<Changes> changes) {
        Map<UUID, List<Changes>> routed = new HashMap<>();
        for (Changes change : changes) {
            Set<UUID> pieces = new HashSet<>();
            add(pieces, change.before().get("piece"));
            add(pieces, change.after().get("piece"));
            add(pieces, change.value("pieceId"));
            switch (change.entity()) {
                case "Piece" -> add(pieces, change.entityId());
                case "HeatTreatmentBatch" -> pieces.addAll(query(
                        "select h.piece.id from PieceHeatTreatment h where h.batch.id=:id", change.entityId()));
                case "PieceDefinition" -> pieces.addAll(query(
                        "select p.id from Piece p where p.pieceDefinition.id=:id", change.entityId()));
                case "Project" -> pieces.addAll(query(
                        "select p.id from Piece p where p.pieceDefinition.project.id=:id", change.entityId()));
                case "TensileTestSample", "TensileTestDisposition" -> pieces.addAll(query(
                        "select t.piece.id from TensileTest t where t.id=:id", change.value("tensileTest")));
                case "RadiographyReportLine" -> pieces.addAll(query(
                        "select r.piece.id from RadiographyReport r where r.id=:id", change.value("report")));
                default -> { }
            }
            pieces.forEach(id -> routed.computeIfAbsent(id, key -> new ArrayList<>()).add(change));
        }
        return routed;
    }

    private List<UUID> query(String jpql, String id) {
        if (id == null) return List.of();
        return em.createQuery(jpql, UUID.class).setParameter("id", UUID.fromString(id)).getResultList();
    }

    private static void add(Set<UUID> ids, String id) {
        if (id != null) ids.add(UUID.fromString(id));
    }

    static Domain domain(Changes change) {
        return switch (change.entity()) {
            case "PieceStageHistory", "PieceSubStageHistory", "PieceStageProcessDate", "PieceSubStageProcessDate",
                    "PieceScrapDispatch" -> Domain.PRODUCTION;
            case "TensileTest", "TensileTestSample", "TensileTestDisposition" -> Domain.TENSILE;
            case "PieceHeatTreatment", "HeatTreatmentBatch" -> Domain.HEAT;
            case "RadiographyReport", "RadiographyReportLine", "RadiographyDefect", "RadiographyWorkflowEvent" -> Domain.RT;
            case "PieceWeldingDispatch", "WeldingMapMark" -> Domain.WELDING;
            case "SpectrometryTest" -> Domain.CHEMISTRY;
            default -> Domain.GENERAL;
        };
    }
}
