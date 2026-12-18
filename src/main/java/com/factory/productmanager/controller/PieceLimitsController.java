package com.factory.productmanager.controller;

import com.factory.productmanager.model.dto.PieceLimitsDto.Change;
import com.factory.productmanager.model.dto.PieceLimitsDto.View;
import com.factory.productmanager.service.PieceLimitsService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/pieces/{pieceId}/tensile-limits")
public class PieceLimitsController {
    private final PieceLimitsService service;

    @GetMapping
    public View read(@PathVariable UUID pieceId) {
        return service.read(pieceId);
    }

    @PutMapping
    @PreAuthorize("@permissionChecker.has(authentication, 'MANAGE_PIECE_TENSILE_LIMITS')")
    public View change(@PathVariable UUID pieceId, @Valid @RequestBody Change body, Authentication auth) {
        return service.change(pieceId, body, auth.getName());
    }
}
