package com.factory.productmanager.service;

import com.factory.productmanager.exception.DuplicateResourceException;
import com.factory.productmanager.exception.ResourceNotFoundException;
import com.factory.productmanager.model.dto.PageResponse;
import com.factory.productmanager.model.dto.ProductionLineChangeDto;
import com.factory.productmanager.model.entity.Piece;
import com.factory.productmanager.model.entity.ProductionLineChange;
import com.factory.productmanager.repository.PieceRepository;
import com.factory.productmanager.repository.ProductionLineChangeRepository;
import com.factory.productmanager.repository.ProjectRepository;
import com.factory.productmanager.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.Objects;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ProductionLineChangeService {
    private static final LocalDate EARLIEST_DATE = LocalDate.of(1000, 1, 1);
    private static final LocalDate LATEST_DATE = LocalDate.of(3798, 12, 31);

    private final tools.jackson.databind.ObjectMapper json;
    private final ProjectRepository projects;
    private final PieceRepository pieces;
    private final UserRepository users;
    private final ProductionLineChangeRepository changes;

    public PageResponse<ProductionLineChangeDto.Row> list(UUID projectId, int page, int size) {
        requireProject(projectId);
        var pageRequest = PageRequest.of(Math.max(0, page), Math.max(1, Math.min(size, 100)));
        return PageResponse.from(
                changes.findByPiece_PieceDefinition_Project_IdOrderByStartDateDescIdDesc(projectId, pageRequest),
                this::toRow);
    }

    public ProductionLineChangeDto.Options options(UUID projectId) {
        requireProject(projectId);
        return new ProductionLineChangeDto.Options(
                pieces.findProductionLineChangeOptions(projectId),
                users.findProductionLineChangeResponsibles());
    }

    @Transactional
    public ProductionLineChangeDto.Row create(UUID projectId, ProductionLineChangeDto.Input input) {
        var change = new ProductionLineChange();
        apply(projectId, change, input);
        return toRow(changes.saveAndFlush(change));
    }

    @Transactional
    public ProductionLineChangeDto.Row update(UUID projectId, UUID id, ProductionLineChangeDto.Update update) {
        var change = changes.findByIdAndPiece_PieceDefinition_Project_Id(id, projectId)
                .orElseThrow(() -> new ResourceNotFoundException("سابقهٔ تغییر در این پروژه پیدا نشد"));
        if (change.getVersion() != update.version()) {
            throw new DuplicateResourceException("این تغییر قبلاً ویرایش شده است؛ فهرست را تازه کنید");
        }
        apply(projectId, change, update.change());
        return toRow(changes.saveAndFlush(change));
    }

    private void apply(UUID projectId, ProductionLineChange change, ProductionLineChangeDto.Input input) {
        validateDates(input.startDate(), input.endDate());
        // Catalog deletion also locks pieces before counting or deleting their dependent records.
        Piece piece = pieces.lockById(input.pieceId())
                .filter(candidate -> candidate.getPieceDefinition().getProject().getId().equals(projectId))
                .orElseThrow(() -> new ResourceNotFoundException("قطعه در این پروژه پیدا نشد"));

        if (!Objects.equals(change.getResponsibleId(), input.responsibleId())) {
            var user = users.findById(input.responsibleId())
                    .filter(candidate -> !candidate.isDisabled())
                    .orElseThrow(() -> new IllegalArgumentException("مسئول را از میان کاربران فعال انتخاب کنید"));
            change.setResponsibleId(user.getId());
            String fullName = user.getFullName();
            change.setResponsibleName(fullName == null || fullName.isBlank() ? user.getUsername() : fullName);
        }

        // Old clients can still edit the descriptive fields without losing a plan.
        if (input.plan() != null) {
            change.setEvaluationPlan(json.writeValueAsString(input.plan()));
        }
        change.setPiece(piece);
        change.setDescription(input.description().strip());
        change.setStartDate(input.startDate());
        change.setEndDate(input.endDate());
    }

    private static void validateDates(LocalDate start, LocalDate end) {
        if (start.isBefore(EARLIEST_DATE) || start.isAfter(LATEST_DATE)
                || (end != null && (end.isBefore(EARLIEST_DATE) || end.isAfter(LATEST_DATE)))) {
            throw new IllegalArgumentException("تاریخ خارج از محدودهٔ قابل ثبت است");
        }
        if (end != null && end.isBefore(start)) {
            throw new IllegalArgumentException("تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد");
        }
    }

    private void requireProject(UUID projectId) {
        if (!projects.existsById(projectId)) {
            throw new ResourceNotFoundException("پروژه پیدا نشد");
        }
    }

    ProductionLineChangeDto.Row toRow(ProductionLineChange change) {
        var piece = change.getPiece();
        var definition = piece.getPieceDefinition();
        return new ProductionLineChangeDto.Row(change.getId(), change.getVersion(), piece.getId(),
                piece.getPieceNumber(), definition.getPieceName(), definition.getRowNum(),
                change.getDescription(), change.getStartDate(), change.getEndDate(),
                change.getResponsibleId(), change.getResponsibleName(), change.getEvaluationPlan() == null ? null
                        : json.readValue(change.getEvaluationPlan(), ProductionLineChangeDto.Plan.class));
    }
}
