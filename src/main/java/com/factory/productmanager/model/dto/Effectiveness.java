package com.factory.productmanager.model.dto;

import com.factory.productmanager.model.dto.ProductionLineChangeDto.*;
import com.factory.productmanager.model.entity.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

public final class Effectiveness {
    private Effectiveness() {}

    public record Entry(UUID projectId, String projectCode, Row change, Decision lastDecision) {}
    public record ConcurrentChange(LocalDate start, String description) {}
    public record Inspection(UUID reportId, UUID lineId, String course, List<String> defects, int reshoots) {}
    public record Test(TensileTestStatus status, BigDecimal uts, BigDecimal ys, BigDecimal el, BigDecimal hb) {}
    public record Observation(UUID id, int number, LocalDate date, boolean archived, PieceStage stage,
                              String melt, List<String> batches, List<Inspection> inspections,
                              Test test, int welds, int repeats, int aging, Long daysToReady) {}
    public record Report(Row change, String projectCode, List<Observation> before, List<Observation> after,
                         int missingDates, int excluded, List<ConcurrentChange> overlaps,
                         Review review, String snapshot, boolean standard) {}
}
