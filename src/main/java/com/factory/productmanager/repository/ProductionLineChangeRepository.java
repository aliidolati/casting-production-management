package com.factory.productmanager.repository;

import com.factory.productmanager.model.entity.ProductionLineChange;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface ProductionLineChangeRepository extends JpaRepository<ProductionLineChange, UUID> {
    @EntityGraph(attributePaths = {"piece", "piece.pieceDefinition"})
    Page<ProductionLineChange> findByPiece_PieceDefinition_Project_IdOrderByStartDateDescIdDesc(
            UUID projectId, Pageable pageable);

    Optional<ProductionLineChange> findByIdAndPiece_PieceDefinition_Project_Id(UUID id, UUID projectId);
}
