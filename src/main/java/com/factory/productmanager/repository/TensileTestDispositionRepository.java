package com.factory.productmanager.repository;

import com.factory.productmanager.model.entity.TensileNextStage;
import com.factory.productmanager.model.entity.TensileTestDisposition;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.UUID;

public interface TensileTestDispositionRepository extends JpaRepository<TensileTestDisposition, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT d FROM TensileTestDisposition d WHERE d.tensileTest.id = :testId")
    Optional<TensileTestDisposition> findByTestIdForDeletion(@Param("testId") UUID testId);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("SELECT d FROM TensileTestDisposition d WHERE d.id = :id")
    Optional<TensileTestDisposition> findForHeatTreatmentLink(@Param("id") UUID id);

    @Query("""
            SELECT COUNT(d)
            FROM TensileTestDisposition d
            WHERE d.tensileTest.piece.id = :pieceId
              AND d.nextStage = :nextStage
            """)
    long countByPieceIdAndNextStage(@Param("pieceId") UUID pieceId, @Param("nextStage") TensileNextStage nextStage);
}
