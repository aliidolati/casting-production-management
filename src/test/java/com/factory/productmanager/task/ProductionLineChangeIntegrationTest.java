package com.factory.productmanager.task;

import com.factory.productmanager.model.dto.ProductionLineChangeDto.Input;
import com.factory.productmanager.model.dto.ProductionLineChangeDto.Update;
import com.factory.productmanager.model.entity.Permission;
import com.factory.productmanager.model.entity.Piece;
import com.factory.productmanager.model.entity.PieceStage;
import com.factory.productmanager.model.entity.Role;
import com.factory.productmanager.repository.ProductionLineChangeRepository;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:production_changes;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class ProductionLineChangeIntegrationTest extends TaskTestBase {
    private static final LocalDate START = LocalDate.of(2026, 11, 20);
    private Piece piece;
    private Piece foreignPiece;
    private String path;

    @Autowired private ProductionLineChangeRepository changes;

    @BeforeEach
    void seedProjects() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        piece = newPiece("PC-" + suffix, "پوسته نمونه", 24);
        foreignPiece = newPiece("OTHER-" + suffix, "درپوش نمونه", 24);
        path = pathFor(piece);
    }

    @Test
    void scopesHistoryAndOptionsToTheProjectAndDelegatesWritesIndependently() throws Exception {
        var editor = newUser("changes-" + UUID.randomUUID(), Role.ADMIN, Set.of(Permission.MANAGE_PRODUCTION_LINE_CHANGES));
        var projectEditor = newUser("catalog-" + UUID.randomUUID(), Role.ADMIN, Set.of(Permission.MANAGE_PROJECTS));

        call(get(path), null).andExpect(status().isUnauthorized());
        call(get(path), outsider).andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
        call(get(path + "/options"), outsider).andExpect(status().isForbidden());
        call(post(path), projectEditor, input(piece.getId(), worker.getId(), null)).andExpect(status().isForbidden());
        call(get(path + "/options"), editor).andExpect(status().isOk())
                .andExpect(jsonPath("$.pieces[*].id", contains(piece.getId().toString())))
                .andExpect(jsonPath("$.responsibles[*].id", hasItem(worker.getId().toString())))
                .andExpect(jsonPath("$.responsibles[*].id", not(hasItem(disabledWorker.getId().toString()))));
        call(post(path), editor, input(foreignPiece.getId(), worker.getId(), null)).andExpect(status().isNotFound());
        call(post(path), editor, input(piece.getId(), disabledWorker.getId(), null)).andExpect(status().isBadRequest());

        String id = createChange();
        call(put(path + "/" + id), outsider, new Update(0L, input(piece.getId(), worker.getId(), START)))
                .andExpect(status().isForbidden());
        call(put(pathFor(foreignPiece) + "/" + id), editor, new Update(0L, input(foreignPiece.getId(), worker.getId(), START)))
                .andExpect(status().isNotFound());
        call(get(pathFor(foreignPiece)), editor).andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
        call(get(path), outsider).andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(id));
    }

    @Test
    void validatesDatesKeepsArchivedPieceHistoryAndRejectsStaleEdits() throws Exception {
        call(post(path), admin, input(piece.getId(), worker.getId(), START.minusDays(1))).andExpect(status().isBadRequest());

        String id = createChange();
        call(post(path), admin, new Input(piece.getId(), "دومین تغییر", START.plusDays(1), null, worker.getId()))
                .andExpect(status().isCreated());
        call(get(path).param("size", "1"), outsider)
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.items[0].description").value("دومین تغییر"));

        call(delete("/api/pieces/" + piece.getId()), admin).andExpect(status().isNoContent());
        call(get(path + "/options"), admin).andExpect(status().isOk()).andExpect(jsonPath("$.pieces[0].archived").value(true));

        // A missing or disabled account can remain assigned when an older change is completed.
        worker.setDisabled(true);
        userRepository.saveAndFlush(worker);
        var update = new Update(0L, input(piece.getId(), worker.getId(), START));
        call(put(path + "/" + id), admin, update).andExpect(status().isOk())
                .andExpect(jsonPath("$.endDate").value(START.toString()))
                .andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.responsibleName").value(worker.getFullName()));
        call(put(path + "/" + id), admin, update).andExpect(status().isConflict());
        call(get(path).param("size", "1").param("page", "1"), outsider).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(id))
                .andExpect(jsonPath("$.items[0].version").value(1));

        var archived = pieceRepository.findById(piece.getId()).orElseThrow();
        assertNotNull(archived.getArchivedAt());
        assertEquals(PieceStage.NOT_STARTED, archived.getCurrentStage());
    }

    @Test
    void showsTheImpactInCatalogDeletionAndDeletesTheDependentHistoryOnlyOnConfirmation() throws Exception {
        String id = createChange();
        String url = "/api/projects/" + piece.getPieceDefinition().getProject().getId();
        var preview = call(get(url + "/deletion-preview"), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.canDelete").value(true))
                .andExpect(jsonPath("$.impacts[?(@.key == 'ProductionLineChange')].count", contains(1)))
                .andReturn().getResponse().getContentAsString();
        String token = JsonPath.read(preview, "$.confirmationToken");
        call(delete(url).param("confirmationToken", token), admin).andExpect(status().isNoContent());
        call(get(path), outsider).andExpect(status().isNotFound());
        assertFalse(changes.existsById(UUID.fromString(id)));
    }

    private String createChange() throws Exception {
        String body = call(post(path), admin, input(piece.getId(), worker.getId(), null))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.pieceNumber").value(24))
                .andExpect(jsonPath("$.description").value("اصلاح راهگاه"))
                .andExpect(jsonPath("$.endDate").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.id");
    }

    private Input input(UUID pieceId, UUID responsibleId, LocalDate end) {
        return new Input(pieceId, "  اصلاح راهگاه  ", START, end, responsibleId);
    }

    private static String pathFor(Piece piece) {
        return "/api/projects/" + piece.getPieceDefinition().getProject().getId() + "/production-line-changes";
    }
}
