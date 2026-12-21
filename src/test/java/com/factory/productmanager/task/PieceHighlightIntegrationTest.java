package com.factory.productmanager.task;

import com.factory.productmanager.model.dto.CancelWeldingRequest;
import com.factory.productmanager.model.dto.SendToWeldingRequest;
import com.factory.productmanager.model.entity.Piece;
import com.factory.productmanager.model.entity.PieceStage;
import com.factory.productmanager.model.entity.RadiographySubStage;
import com.factory.productmanager.model.entity.User;
import com.factory.productmanager.service.PieceService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.ResultActions;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class PieceHighlightIntegrationTest extends TaskTestBase {
    private static final String TRACKING = "/api/pieces/tracking";
    @Autowired PieceService service;
    @Autowired EntityManager em;
    private String project;
    private Piece first;
    private Piece second;

    @BeforeEach
    void pieces() {
        project = "HL-" + UUID.randomUUID().toString().substring(0, 8);
        first = newPiece(project, "Rotor", 1);
        second = new Piece();
        second.setPieceDefinition(first.getPieceDefinition());
        second.setPieceNumber(2);
        pieceRepository.saveAndFlush(second);
    }

    private ResultActions update(User user, boolean highlighted, Piece... pieces) throws Exception {
        var targets = Arrays.stream(pieces).map(p -> Map.of("id", p.getId(), "currentStage", p.getCurrentStage())).toList();
        return call(put(TRACKING + "/highlights"), user, Map.of("highlighted", highlighted, "pieces", targets));
    }

    private void check(User user, Piece... expected) throws Exception {
        var ids = Arrays.stream(expected).map(p -> p.getId().toString()).toArray(String[]::new);
        call(get(TRACKING).param("projectCode", project), user)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.highlightedPieceIds", containsInAnyOrder(ids)));
    }

    @Test
    void bookmarksArePrivateIdempotentAndLimitedToTheReturnedPage() throws Exception {
        long version = first.getVersion();
        update(outsider, true, first, second).andExpect(status().isNoContent());
        update(outsider, true, first).andExpect(status().isNoContent());
        em.flush();
        em.clear();
        check(outsider, first, second);
        check(admin);
        call(get(TRACKING).param("projectCode", project).param("size", "1")
                        .param("sortBy", "pieceNumber").param("sortDir", "asc"), outsider)
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.highlightedPieceIds.length()").value(1))
                .andExpect(jsonPath("$.highlightedPieceIds[0]").value(first.getId().toString()));
        update(worker, true, first).andExpect(status().isNoContent());
        update(outsider, false, first, second).andExpect(status().isNoContent());
        check(worker, first);
        check(outsider);
        assertEquals(version, pieceRepository.findById(first.getId()).orElseThrow().getVersion());
    }

    @Test
    void invalidOrStaleBulkWriteLeavesEveryBookmarkAlone() throws Exception {
        update(null, true, first).andExpect(status().isUnauthorized());
        update(worker, true).andExpect(status().isBadRequest());
        update(worker, true, first, first).andExpect(status().isBadRequest());
        update(worker, true, first).andExpect(status().isNoContent());
        for (UUID id : List.of(second.getId(), UUID.randomUUID())) {
            call(put(TRACKING + "/highlights"), worker, Map.of("highlighted", false, "pieces", List.of(
                    Map.of("id", first.getId(), "currentStage", first.getCurrentStage()),
                    Map.of("id", id, "currentStage", "TENSILE"))))
                    .andExpect(id.equals(second.getId()) ? status().isBadRequest() : status().isNotFound());
        }
        check(worker, first);
    }

    @Test
    void substageKeepsBookmarksButStageMoveClearsAllOwnersEvenAfterReturn() throws Exception {
        service.applyTrustedStageMove(first.getId(), PieceStage.RADIOGRAPHY, RadiographySubStage.INTERPRETATION,
                null, null, admin.getUsername());
        update(worker, true, first, second).andExpect(status().isNoContent());
        update(admin, true, first).andExpect(status().isNoContent());
        service.moveInterpretationToVtByWorkflow(first.getId(), admin.getUsername());
        check(worker, first, second);
        service.applyTrustedStageMove(first.getId(), PieceStage.TENSILE, admin.getUsername(), null);
        service.applyTrustedStageMove(first.getId(), PieceStage.RADIOGRAPHY, admin.getUsername(), null);
        check(worker, second);
        check(admin);
    }

    @Test
    void dispatchAndCancellationClearBookmarksWithoutInvalidatingWeldingVersion() throws Exception {
        update(worker, true, first).andExpect(status().isNoContent());
        var send = new SendToWeldingRequest();
        send.setDefectType("CR");
        service.sendToWeldingStation(first.getId(), send, admin.getUsername());
        check(worker);
        update(worker, true, first).andExpect(status().isNoContent());
        var dispatchId = service.getWeldingDispatches(first.getId()).get(0).getId();
        service.cancelWeldingDispatch(first.getId(), dispatchId, new CancelWeldingRequest("test", true), admin.getUsername());
        check(worker);
    }
}
