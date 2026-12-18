package com.factory.productmanager.repository;

import com.factory.productmanager.model.entity.PieceHeatTreatment;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.UUID;

public interface PieceHeatTreatmentRepository extends JpaRepository<PieceHeatTreatment, UUID> {

    List<PieceHeatTreatment> findByPieceIdOrderByCreatedAtDesc(UUID pieceId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT r FROM PieceHeatTreatment r WHERE r.tensileDisposition.id = :dispositionId ORDER BY r.id")
    List<PieceHeatTreatment> findByDispositionForUpdate(@Param("dispositionId") UUID dispositionId);

    @Query("""
        SELECT r FROM PieceHeatTreatment r
        JOIN FETCH r.piece p
        JOIN FETCH p.pieceDefinition d
        JOIN FETCH d.project
        WHERE r.batch.id = :batchId
        ORDER BY r.createdAt ASC
        """)
    List<PieceHeatTreatment> findWithPieceByBatchIdOrderByCreatedAtAsc(@Param("batchId") UUID batchId);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT r FROM PieceHeatTreatment r JOIN FETCH r.piece WHERE r.batch.id=:batchId ORDER BY r.id")
    List<PieceHeatTreatment> lockMembers(@Param("batchId") UUID batchId);

    long countByBatchId(UUID batchId);

    boolean existsByBatchIdAndPieceId(UUID batchId, UUID pieceId);
}
