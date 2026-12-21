package com.factory.productmanager.repository;

import com.factory.productmanager.model.entity.PieceHighlight;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.Set;
import java.util.UUID;

public interface PieceHighlightRepository extends JpaRepository<PieceHighlight, UUID> {
    @Query("select h.piece.id from PieceHighlight h where h.owner.id = :ownerId and h.piece.id in :ids")
    Set<UUID> highlightedIds(UUID ownerId, Collection<UUID> ids);

    @Modifying
    @Query("delete from PieceHighlight h where h.owner.id = :ownerId and h.piece.id in :ids")
    void removeForOwner(UUID ownerId, Collection<UUID> ids);

    // Flush the stage update first so a concurrent bookmark cannot slip between deletion and movement.
    @Modifying(flushAutomatically = true)
    @Query("delete from PieceHighlight h where h.piece.id = :pieceId")
    void clearForStageChange(UUID pieceId);
}
