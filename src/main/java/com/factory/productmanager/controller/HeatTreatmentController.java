package com.factory.productmanager.controller;

import com.factory.productmanager.model.dto.CreatePieceHeatTreatmentRequest;
import com.factory.productmanager.model.dto.HeatTreatmentBatchResponse;
import com.factory.productmanager.model.dto.NextBatchCodeResponse;
import com.factory.productmanager.model.dto.PieceHeatTreatmentResponse;
import com.factory.productmanager.model.dto.UpdateHeatTreatmentBatchRequest;
import com.factory.productmanager.service.HeatTreatmentService;
import com.factory.productmanager.model.dto.HeatReview;
import com.factory.productmanager.service.HeatReviewService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
public class HeatTreatmentController {

    private final HeatTreatmentService heatTreatmentService;
    private final HeatReviewService review;

    @GetMapping("/api/heat-treatment-batches/review")
    @PreAuthorize("hasRole('MANAGER')")
    public List<HeatReview.Summary> preview(Authentication auth) {
        return review.preview(auth.getName());
    }

    @PostMapping("/api/heat-treatment-batches/review")
    @PreAuthorize("hasRole('MANAGER')")
    public int classify(@Valid @RequestBody HeatReview.Request request, Authentication auth) {
        return review.apply(request,auth.getName());
    }

    @GetMapping("/api/pieces/{pieceId}/heat-treatments")
    public ResponseEntity<List<PieceHeatTreatmentResponse>> getByPiece(
            @PathVariable UUID pieceId,
            Authentication authentication
    ) {
        return ResponseEntity.ok(heatTreatmentService.getByPiece(pieceId, authentication.getName()));
    }

    @PostMapping("/api/pieces/{pieceId}/heat-treatments")
    @PreAuthorize("@permissionChecker.has(authentication, 'MANAGE_HEAT_TREATMENT_LOG')")
    public ResponseEntity<PieceHeatTreatmentResponse> recordForPiece(
            @PathVariable UUID pieceId,
            @Valid @RequestBody CreatePieceHeatTreatmentRequest request,
            Authentication authentication
    ) {
        PieceHeatTreatmentResponse response =
                heatTreatmentService.recordForPiece(pieceId, request, authentication.getName());
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @DeleteMapping("/api/heat-treatments/{id}")
    @PreAuthorize("@permissionChecker.has(authentication, 'MANAGE_HEAT_TREATMENT_LOG')")
    public ResponseEntity<Void> deleteRecord(@PathVariable UUID id) {
        heatTreatmentService.deleteRecord(id);
        return ResponseEntity.noContent().build();
    }

    /** محموله‌های امروز، برای فهرست پیشنهاد در فرم ثبت */
    @GetMapping("/api/heat-treatment-batches")
    public ResponseEntity<List<HeatTreatmentBatchResponse>> getTodayBatches() {
        return ResponseEntity.ok(heatTreatmentService.getTodayBatches());
    }

    /**
     * استعلام دقیق یک کد محموله. کد به‌صورت query parameter می‌آید تا کدهای
     * حاوی کاراکترهای مسیر هم بدون مشکل جست‌وجو شوند.
     */
    @GetMapping("/api/heat-treatment-batches/by-code")
    public ResponseEntity<HeatTreatmentBatchResponse> findBatchByCode(@RequestParam String code) {
        return heatTreatmentService.findBatchByCode(code)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    /** کد پیشنهادی برای محموله‌ی جدید؛ code می‌تواند null باشد */
    @GetMapping("/api/heat-treatment-batches/next-code")
    public ResponseEntity<NextBatchCodeResponse> nextBatchCode() {
        return ResponseEntity.ok(
                new NextBatchCodeResponse(heatTreatmentService.suggestNextBatchCode().orElse(null))
        );
    }

    @GetMapping("/api/heat-treatment-batches/archive")
    public com.factory.productmanager.model.dto.PageResponse<HeatTreatmentBatchResponse> archive(@RequestParam(required=false) String code,@RequestParam(required=false) java.time.LocalDate from,@RequestParam(required=false) java.time.LocalDate to,@RequestParam(required=false) com.factory.productmanager.model.entity.FurnaceSize furnace,@RequestParam(required=false) String kind,@RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="25") int size){return heatTreatmentService.archive(code,from,to,furnace,kind,page,size);}
    @GetMapping("/api/heat-treatment-batches/{id}")
    public HeatTreatmentBatchResponse details(@PathVariable UUID id){return heatTreatmentService.details(id);}
    @GetMapping("/api/heat-treatment-batches/{id}/history")
    public com.factory.productmanager.model.dto.PageResponse<com.factory.productmanager.model.entity.HeatBatchEvent> history(@PathVariable UUID id,@RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="25") int size,Authentication a){return heatTreatmentService.history(id,page,size,a.getName());}

    @PatchMapping("/api/heat-treatment-batches/{id}")
    @PreAuthorize("@permissionChecker.has(authentication, 'EDIT_HEAT_TREATMENT_BATCH')")
    public ResponseEntity<HeatTreatmentBatchResponse> updateBatch(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateHeatTreatmentBatchRequest request,Authentication authentication
    ) {
        return ResponseEntity.ok(heatTreatmentService.updateBatch(id, request,authentication.getName()));
    }
}
