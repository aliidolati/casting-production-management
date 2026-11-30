package com.factory.productmanager.repository;

import com.factory.productmanager.model.entity.*;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Repository
@RequiredArgsConstructor
public class AgingAnalysisRepository {
    private final EntityManager em;

    public List<UUID> pieceIds(String projectCode, LocalDate to, boolean archived, UUID cursor, int limit) {
        String hql = """
                SELECT p.id FROM Piece p
                WHERE EXISTS (SELECT h.id FROM PieceHeatTreatment h
                    WHERE h.piece = p
                """ + (to == null ? "" : " AND h.batch.treatmentDate <= :dateTo") + ")"
                + (projectCode == null ? "" : " AND lower(p.pieceDefinition.project.code) = :project")
                + (archived ? "" : " AND p.archivedAt IS NULL")
                + (cursor == null ? "" : " AND p.id > :cursor")
                + " ORDER BY p.id";
        TypedQuery<UUID> query = em.createQuery(hql, UUID.class);
        if (to != null) query.setParameter("dateTo", to);
        if (projectCode != null) query.setParameter("project", projectCode);
        if (cursor != null) query.setParameter("cursor", cursor);
        return query.setMaxResults(limit).getResultList();
    }

    public List<PieceHeatTreatment> operations(List<UUID> ids) {
        return em.createQuery("""
                SELECT h FROM PieceHeatTreatment h
                JOIN FETCH h.piece p JOIN FETCH p.pieceDefinition def JOIN FETCH def.project
                JOIN FETCH h.batch
                LEFT JOIN FETCH h.tensileDisposition d
                LEFT JOIN FETCH d.responsibleUser
                WHERE p.id IN :ids
                """, PieceHeatTreatment.class).setParameter("ids", ids).getResultList();
    }

    public List<TensileTest> tests(List<UUID> ids) {
        return em.createQuery("""
                SELECT t FROM TensileTest t LEFT JOIN FETCH t.samples LEFT JOIN FETCH t.disposition
                WHERE t.piece.id IN :ids ORDER BY t.createdAt
                """, TensileTest.class).setParameter("ids", ids).getResultList();
    }

    public List<PieceStageHistory> mainStages(List<UUID> ids) {
        return em.createQuery("""
                SELECT h FROM PieceStageHistory h WHERE h.piece.id IN :ids ORDER BY h.changedAt
                """, PieceStageHistory.class).setParameter("ids", ids).getResultList();
    }

    public List<PieceSubStageHistory> heatStages(List<UUID> ids) {
        return em.createQuery("""
                SELECT h FROM PieceSubStageHistory h WHERE h.piece.id IN :ids AND h.kind = :kind ORDER BY h.changedAt
                """, PieceSubStageHistory.class).setParameter("ids", ids).setParameter("kind", SubStageKind.HEAT_TREATMENT)
                .getResultList();
    }

    public List<String> projects() {
        return em.createQuery("""
                SELECT DISTINCT p.code FROM PieceHeatTreatment h JOIN h.piece.pieceDefinition.project p ORDER BY p.code
                """, String.class).getResultList();
    }

    public List<String> parts() {
        return em.createQuery("""
                SELECT DISTINCT d.pieceName FROM PieceHeatTreatment h JOIN h.piece.pieceDefinition d ORDER BY d.pieceName
                """, String.class).getResultList();
    }

    public void releaseReadBatch() {
        em.clear();
    }
}
