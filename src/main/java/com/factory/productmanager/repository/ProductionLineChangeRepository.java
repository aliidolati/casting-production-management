package com.factory.productmanager.repository;

import com.factory.productmanager.model.entity.ProductionLineChange;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Optional;
import java.util.UUID;

public interface ProductionLineChangeRepository extends JpaRepository<ProductionLineChange, UUID> {
    @EntityGraph(attributePaths = {"piece", "piece.pieceDefinition"})
    Page<ProductionLineChange> findByPiece_PieceDefinition_Project_IdOrderByStartDateDescIdDesc(
            UUID projectId, Pageable pageable);

    @EntityGraph(attributePaths = {"piece", "piece.pieceDefinition", "piece.pieceDefinition.project"})
    @Query("""
            select c from ProductionLineChange c join c.piece.pieceDefinition d
            where :query = '' or locate(lower(:query),lower(c.description)) > 0
               or locate(lower(:query),lower(d.project.code)) > 0 or locate(:query,d.pieceName) > 0
               or locate(:query,c.responsibleName) > 0 or locate(:query,c.evaluationPlan) > 0
               or locate(:query,c.evaluationReview) > 0
            order by c.startDate desc, c.id desc
            """)
    Page<ProductionLineChange> searchEvaluations(String query, Pageable pageable);

    Optional<ProductionLineChange> findByIdAndPiece_PieceDefinition_Project_Id(UUID id, UUID projectId);
}
