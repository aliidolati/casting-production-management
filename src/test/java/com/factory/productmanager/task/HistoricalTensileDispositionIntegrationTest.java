package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.PieceStageHistoryRepository;
import com.factory.productmanager.repository.SystemNotificationReadRepository;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import java.time.*;
import java.math.BigDecimal;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class HistoricalTensileDispositionIntegrationTest extends TaskTestBase {
    @Autowired PieceStageHistoryRepository histories;
    @Autowired SystemNotificationReadRepository notificationReads;
    private Piece piece() {
        var p=newPiece("HISTORY-"+UUID.randomUUID(),"قطعه آزمایشی",1);
        p.getPieceDefinition().setMinUts(new BigDecimal("300"));definitionRepository.saveAndFlush(p.getPieceDefinition());
        p.setCurrentStage(PieceStage.TENSILE);return pieceRepository.saveAndFlush(p);
    }
    private String test(Piece p,int uts) throws Exception {
        return JsonPath.read(call(post("/api/pieces/"+p.getId()+"/tensile-tests"),admin,
                Map.of("samples",List.of(Map.of("uts",uts,"ys",90,"el",2))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(),"$.id");
    }
    private Map<String,Object> decision(String next) {
        Map<String,Object> body=new HashMap<>();body.put("dispositionDate","2026-11-01");body.put("nextStage",next);
        body.put("inspectionResult",next.equals("APPROVED")?"ACCEPTED":"REJECTED");body.put("durationHours",1);return body;
    }
    private Piece reload(Piece p) { pieceRepository.flush();return pieceRepository.findById(p.getId()).orElseThrow(); }

    @Test
    void testEntryOperatorCanDeleteAManuallyRejectedTestLinkedToAHeatTreatment() throws Exception {
        Piece piece = piece();
        String testId = test(piece, 100);
        String testUrl = "/api/tensile-tests/" + testId;
        String heatUrl = "/api/pieces/" + piece.getId() + "/heat-treatments";
        User operator = newUser("tensile-delete-" + UUID.randomUUID(), Role.OPERATOR,
                Set.of(Permission.MANAGE_PIECE_ASSIGNMENT));
        User reviewer = newUser("tensile-review-" + UUID.randomUUID(), Role.OPERATOR,
                Set.of(Permission.REVIEW_TENSILE_TEST));
        String response = call(put(testUrl + "/disposition"), reviewer, decision("AGING"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"))
                .andExpect(jsonPath("$.canDelete").value(true))
                .andReturn().getResponse().getContentAsString();
        String dispositionId = JsonPath.read(response, "$.disposition.id");
        String batchCode = "HT-" + UUID.randomUUID();
        call(post(heatUrl), admin, Map.of("batchCode", batchCode, "treatmentDate", LocalDate.now().isAfter(LocalDate.of(2026,11,2)) ? LocalDate.now().toString() : "2026-11-02", "treatmentStage","سوم",
                "tensileDispositionId", dispositionId, "details", "عملیات آزمایشی"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.tensileDispositionId").value(dispositionId));

        call(delete(testUrl), reviewer).andExpect(status().isForbidden());
        call(delete(testUrl), operator).andExpect(status().isNoContent());
        call(delete(testUrl), operator).andExpect(status().isNotFound());
        call(get("/api/pieces/" + piece.getId() + "/tensile-tests"), operator)
                .andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
        call(get(heatUrl), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].batchCode").value(batchCode))
                .andExpect(jsonPath("$[0].details").value("عملیات آزمایشی"))
                .andExpect(jsonPath("$[0].tensileDispositionId").doesNotExist());
        assertEquals(HeatTreatmentSubStage.STAGE_3, reload(piece).getHeatTreatmentSubStage());
        assertEquals(PieceStage.HEAT_TREATMENT, reload(piece).getCurrentStage());
        assertEquals(1, histories.findByPieceIdOrderByChangedAtDesc(piece.getId()).size());
    }

    @Test
    void deletingAManuallyReviewedAutoApprovalAlsoRemovesItsNotificationAndReceipt() throws Exception {
        Piece piece = piece();
        String testId = test(piece, 400);
        String testUrl = "/api/tensile-tests/" + testId;
        UUID notificationId = notificationRepository.findByTensileTestIdForUpdate(UUID.fromString(testId))
                .orElseThrow().getId();
        call(post("/api/notifications/" + notificationId + "/read"), admin).andExpect(status().isNoContent());
        assertTrue(notificationReads.existsByNotificationIdAndUserId(notificationId, admin.getId()));

        call(put(testUrl + "/disposition"), admin, decision("APPROVED")).andExpect(status().isOk())
                .andExpect(jsonPath("$.disposition.systemGenerated").value(false));
        User operator = newUser("tensile-delete-" + UUID.randomUUID(), Role.OPERATOR,
                Set.of(Permission.MANAGE_PIECE_ASSIGNMENT));
        call(delete(testUrl), operator).andExpect(status().isNoContent());
        pieceRepository.flush();
        assertFalse(notificationRepository.existsById(notificationId));
        assertFalse(notificationReads.existsByNotificationIdAndUserId(notificationId, admin.getId()));
        assertEquals(PieceStage.SHOT_BLASTING, reload(piece).getCurrentStage());
        assertEquals(1, histories.findByPieceIdOrderByChangedAtDesc(piece.getId()).size());
    }

    @Test
    void correctingAnOlderPendingTestApprovesItAndMovesThePieceOnce() throws Exception {
        Piece piece = piece();
        String olderTest = test(piece, 100);
        String newerTest = test(piece, 110);
        User operator = newUser("tensile-edit-" + UUID.randomUUID(), Role.OPERATOR,
                Set.of(Permission.MANAGE_PIECE_ASSIGNMENT));
        String editUrl = "/api/tensile-tests/" + olderTest;
        var correction = Map.of("samples", List.of(Map.of("uts", 350)));

        call(put(editUrl), operator, correction).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"))
                .andExpect(jsonPath("$.belowThreshold").value(false))
                .andExpect(jsonPath("$.disposition.systemGenerated").value(true))
                .andExpect(jsonPath("$.disposition.inspectionResult").value("ACCEPTED"))
                .andExpect(jsonPath("$.disposition.nextStage").value("APPROVED"));
        assertEquals(PieceStage.SHOT_BLASTING, reload(piece).getCurrentStage());
        assertTrue(notificationRepository.existsByTensileTestId(UUID.fromString(olderTest)));

        call(put(editUrl), operator, correction).andExpect(status().isOk());
        var stageHistory = histories.findByPieceIdOrderByChangedAtDesc(piece.getId());
        assertEquals(1, stageHistory.size());
        assertEquals(operator.getFullName(), stageHistory.get(0).getChangedBy());
        call(get("/api/pieces/" + piece.getId() + "/tensile-tests"), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$[1].id").value(newerTest))
                .andExpect(jsonPath("$[1].status").value("PENDING_REVIEW"));
    }

    @Test
    void correctingSamplesStillRequiresAllConfiguredMinimumsToBeMet() throws Exception {
        Piece piece = piece();
        String testId = test(piece, 100);
        String editUrl = "/api/tensile-tests/" + testId;
        var passingSample = Map.of("uts", 350);

        call(put(editUrl), admin, Map.of("samples", List.of(passingSample, Map.of("uts", 200))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING_REVIEW"))
                .andExpect(jsonPath("$.belowThreshold").value(true));
        call(put(editUrl), admin, Map.of("samples", List.of(passingSample, Map.of("ys", 100))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING_REVIEW"))
                .andExpect(jsonPath("$.belowThreshold").value(false))
                .andExpect(jsonPath("$.disposition").doesNotExist());
        assertEquals(PieceStage.TENSILE, reload(piece).getCurrentStage());
        assertFalse(notificationRepository.existsByTensileTestId(UUID.fromString(testId)));
    }

    @Test
    void correctingPassingSamplesDoesNotApproveArchivedOrDownstreamPieces() throws Exception {
        for (PieceStage stage : List.of(PieceStage.TENSILE, PieceStage.READY)) {
            Piece piece = piece();
            String testId = test(piece, 100);
            piece = reload(piece);
            piece.setCurrentStage(stage);
            if (stage == PieceStage.TENSILE) {
                piece.setArchivedAt(LocalDateTime.now());
            }
            pieceRepository.saveAndFlush(piece);

            call(put("/api/tensile-tests/" + testId), admin, Map.of("samples", List.of(Map.of("uts", 350))))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("PENDING_REVIEW"))
                    .andExpect(jsonPath("$.disposition").doesNotExist());
            assertEquals(stage, reload(piece).getCurrentStage());
            assertTrue(histories.findByPieceIdOrderByChangedAtDesc(piece.getId()).isEmpty());
            assertFalse(notificationRepository.existsByTensileTestId(UUID.fromString(testId)));
        }
    }

    @Test
    void correctingPassingSamplesPreservesAnExistingManualDisposition() throws Exception {
        Piece piece = piece();
        String testId = test(piece, 100);
        String editUrl = "/api/tensile-tests/" + testId;
        call(put(editUrl + "/disposition"), admin, decision("NEXT_TENSILE")).andExpect(status().isOk());

        call(put(editUrl), admin, Map.of("samples", List.of(Map.of("uts", 350))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"))
                .andExpect(jsonPath("$.disposition.nextStage").value("NEXT_TENSILE"))
                .andExpect(jsonPath("$.disposition.systemGenerated").value(false));
        assertEquals(PieceStage.TENSILE, reload(piece).getCurrentStage());
        assertFalse(notificationRepository.existsByTensileTestId(UUID.fromString(testId)));
    }

    @Test void editingHistoricalDecisionCannotRerouteDownstreamPieceEvenForManager() throws Exception {
        var reviewer=newUser("tensile-review-"+UUID.randomUUID(),Role.OPERATOR,Set.of(Permission.REVIEW_TENSILE_TEST));
        for(User as:List.of(admin,reviewer)) {
            var p=piece();String id=test(p,100);
            call(put("/api/tensile-tests/"+id+"/disposition"),as,decision("RE_OPERATION")).andExpect(status().isOk());
            p=reload(p);assertEquals(PieceStage.HEAT_TREATMENT,p.getCurrentStage());
            p.setCurrentStage(PieceStage.READY);p.setProcessDate(LocalDate.of(2026,10,25));pieceRepository.saveAndFlush(p);
            long count=histories.findByPieceIdOrderByChangedAtDesc(p.getId()).size();
            call(put("/api/tensile-tests/"+id+"/disposition"),as,decision("AGING")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.disposition.nextStage").value("AGING"));
            p=reload(p);assertEquals(PieceStage.READY,p.getCurrentStage());assertEquals(LocalDate.of(2026,10,25),p.getProcessDate());
            assertEquals(count,histories.findByPieceIdOrderByChangedAtDesc(p.getId()).size());
        }
    }
    @Test void explicitMovementIsRejectedForDownstreamOrArchivedPieceBeforeEditingDecision() throws Exception {
        var p=piece();String id=test(p,100);
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,decision("RE_OPERATION")).andExpect(status().isOk());
        var body=decision("APPROVED");body.put("applyStageMove",true);
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,body).andExpect(status().isBadRequest());
        assertEquals(PieceStage.HEAT_TREATMENT,reload(p).getCurrentStage());
        call(get("/api/pieces/"+p.getId()+"/tensile-tests"),admin).andExpect(jsonPath("$[0].disposition.nextStage").value("RE_OPERATION"));
        p=reload(p);p.setCurrentStage(PieceStage.TENSILE);p.setArchivedAt(LocalDateTime.now());pieceRepository.saveAndFlush(p);
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,body).andExpect(status().isBadRequest());
    }
    @Test
    void explicitlyApplyingAnOlderDecisionMovesOnlyThePieceAndSavesTheSelectedTest() throws Exception {
        Piece piece = piece();
        String olderTest = test(piece, 100);
        String newerTest = test(piece, 110);
        String testsUrl = "/api/pieces/" + piece.getId() + "/tensile-tests";
        String dispositionUrl = "/api/tensile-tests/" + olderTest + "/disposition";

        call(put(dispositionUrl), admin, decision("RE_OPERATION")).andExpect(status().isOk());
        assertEquals(PieceStage.TENSILE, reload(piece).getCurrentStage());
        assertTrue(histories.findByPieceIdOrderByChangedAtDesc(piece.getId()).isEmpty());

        var saveAndMove = decision("AGING");
        saveAndMove.put("applyStageMove", true);
        call(put(dispositionUrl), admin, saveAndMove).andExpect(status().isOk())
                .andExpect(jsonPath("$.disposition.nextStage").value("AGING"));

        Piece moved = reload(piece);
        assertEquals(PieceStage.HEAT_TREATMENT, moved.getCurrentStage());
        assertEquals(HeatTreatmentSubStage.STAGE_3, moved.getHeatTreatmentSubStage());
        assertEquals(1, histories.findByPieceIdOrderByChangedAtDesc(piece.getId()).size());
        call(get(testsUrl), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$[1].id").value(newerTest))
                .andExpect(jsonPath("$[1].status").value("PENDING_REVIEW"))
                .andExpect(jsonPath("$[1].disposition").doesNotExist());
    }
    @Test void editingCurrentDecisionRequiresSeparateExplicitChoiceToMovePiece() throws Exception {
        var p=piece();String id=test(p,100);
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,decision("NEXT_TENSILE")).andExpect(status().isOk());
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,decision("APPROVED")).andExpect(status().isOk());
        assertEquals(PieceStage.TENSILE,reload(p).getCurrentStage());
        var explicit=decision("APPROVED");explicit.put("applyStageMove",true);
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,explicit).andExpect(status().isOk());
        assertEquals(PieceStage.SHOT_BLASTING,reload(p).getCurrentStage());
        assertEquals(1,histories.findByPieceIdOrderByChangedAtDesc(p.getId()).size());
    }
    @Test void firstDecisionOnHistoricalPendingTestOnlyRecordsData() throws Exception {
        var p=piece();String id=test(p,100);p=reload(p);p.setCurrentStage(PieceStage.DELIVERED);pieceRepository.saveAndFlush(p);
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,decision("RE_OPERATION")).andExpect(status().isOk());
        assertEquals(PieceStage.DELIVERED,reload(p).getCurrentStage());
        assertTrue(histories.findByPieceIdOrderByChangedAtDesc(p.getId()).isEmpty());
    }
    @Test void freshCurrentDecisionRetainsExistingAutomaticMovementBehavior() throws Exception {
        var p=piece();String id=test(p,100);
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,decision("AGING")).andExpect(status().isOk());
        p=reload(p);assertEquals(PieceStage.HEAT_TREATMENT,p.getCurrentStage());assertEquals(HeatTreatmentSubStage.STAGE_3,p.getHeatTreatmentSubStage());
    }
    @Test void systemApprovedDecisionCorrectionDoesNotReverseAutomaticMovement() throws Exception {
        var p=piece();String id=test(p,400);assertEquals(PieceStage.SHOT_BLASTING,reload(p).getCurrentStage());
        long count=histories.findByPieceIdOrderByChangedAtDesc(p.getId()).size();
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,decision("AGING")).andExpect(status().isOk())
                .andExpect(jsonPath("$.disposition.systemGenerated").value(false));
        assertEquals(PieceStage.SHOT_BLASTING,reload(p).getCurrentStage());assertEquals(count,histories.findByPieceIdOrderByChangedAtDesc(p.getId()).size());
    }
    @Test void explicitRecordOnlySaveDoesNotMoveCurrentPiece() throws Exception {
        var p=piece();String id=test(p,100);var body=decision("APPROVED");body.put("applyStageMove",false);
        call(put("/api/tensile-tests/"+id+"/disposition"),admin,body).andExpect(status().isOk());
        assertEquals(PieceStage.TENSILE,reload(p).getCurrentStage());
    }

    private String limitUrl(Piece p) {
        return "/api/pieces/" + p.getId() + "/tensile-limits";
    }

    private Map<String,Object> limits(Piece p, int uts) {
        return Map.of("version", p.getVersion(), "base", Map.of("uts", 300),
                "uts", uts, "reason", "درخواست مشتری");
    }

    @Test
    void dedicatedLimitsGateEntryCorrectionAndPreserveApprovedHistory() throws Exception {
        Piece p = piece();
        Piece other = new Piece();
        other.setPieceDefinition(p.getPieceDefinition());
        other.setPieceNumber(2);
        other.setCurrentStage(PieceStage.TENSILE);
        pieceRepository.saveAndFlush(other);
        User editor = newUser("limits-" + UUID.randomUUID(), Role.OPERATOR,
                Set.of(Permission.MANAGE_PIECE_TENSILE_LIMITS));
        var request = limits(p, 400);
        call(put(limitUrl(p)), worker, request).andExpect(status().isForbidden());
        call(put(limitUrl(p)), editor, request).andExpect(status().isOk())
                .andExpect(jsonPath("$.effective.uts").value(400.0));
        call(get(limitUrl(other)), worker).andExpect(status().isOk())
                .andExpect(jsonPath("$.effective.uts").value(300.0));
        String id = test(p, 350);
        String url = "/api/pieces/" + p.getId() + "/tensile-tests";
        call(get(url), admin).andExpect(jsonPath("$[0].belowThreshold").value(true))
                .andExpect(jsonPath("$[0].minUts").value(400.0));
        assertEquals(PieceStage.TENSILE, reload(p).getCurrentStage());
        call(put("/api/tensile-tests/" + id), admin, Map.of("samples", List.of(Map.of("uts", 400))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        assertEquals(PieceStage.SHOT_BLASTING, reload(p).getCurrentStage());
        call(put(limitUrl(p)), editor, limits(reload(p), 500)).andExpect(status().isOk());
        call(get(url), admin).andExpect(jsonPath("$[0].minUts").value(400.0))
                .andExpect(jsonPath("$[0].status").value("APPROVED"));
        call(get("/api/record-edits/piece-limits/" + p.getId()), editor)
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(2));
        call(put(limitUrl(p)), editor, request).andExpect(status().isBadRequest());
    }

    @Test
    void rowIncreaseReevaluatesPendingTestsAndResetNeverMovesPiece() throws Exception {
        Piece p = piece();
        call(put(limitUrl(p)), admin, limits(p, 400)).andExpect(status().isOk());
        test(p, 350);
        var reset = Map.of("version", reload(p).getVersion(), "base", Map.of("uts", 300),
                "reset", true, "reason", "بازگشت به ردیف");
        call(put(limitUrl(p)), admin, reset).andExpect(status().isOk())
                .andExpect(jsonPath("$.effective.uts").value(300.0));
        String url = "/api/pieces/" + p.getId() + "/tensile-tests";
        call(get(url), admin).andExpect(jsonPath("$[0].belowThreshold").value(false))
                .andExpect(jsonPath("$[0].status").value("PENDING_REVIEW"));
        call(put(limitUrl(p)), admin, limits(reload(p), 370)).andExpect(status().isOk());
        call(put("/api/piece-definitions/" + p.getPieceDefinition().getId()), admin,
                Map.of("pieceName", "قطعه آزمایشی", "rowNum", 1, "minUts", 450, "minYs", 100))
                .andExpect(status().isOk());
        call(get(url), admin).andExpect(jsonPath("$[0].belowThreshold").value(true))
                .andExpect(jsonPath("$[0].minUts").value(450.0))
                .andExpect(jsonPath("$[0].minYs").value(100.0));
        assertEquals(PieceStage.TENSILE, reload(p).getCurrentStage());
    }

    @Test
    void overrideCannotWeakenTheRow() throws Exception {
        Piece p = piece();
        call(put(limitUrl(p)), admin, limits(p, 299)).andExpect(status().isBadRequest());
    }

    @Test
    void archivedLimitsCannotBeChanged() throws Exception {
        Piece p = piece();
        p.setArchivedAt(LocalDateTime.now());
        pieceRepository.saveAndFlush(p);
        call(put(limitUrl(p)), admin, limits(p, 400)).andExpect(status().isBadRequest());
    }
}
