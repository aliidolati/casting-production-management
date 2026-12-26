package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.entity.DefectStatus;

import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;

/** A single denominator member, independent of course and report multiplicity. */
public record RadiographyCastingPiece(
        UUID pieceId, Integer pieceNumber, UUID definitionId, Integer rowNum, String pieceName,
        LocalDate castingDate, boolean reported, Set<Finding> findings
) {
    public record Finding(String type, DefectStatus status, boolean repeated) {}
}
