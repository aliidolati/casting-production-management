package com.factory.productmanager.controller;

import com.factory.productmanager.model.dto.RadiographyStampDtos.*;
import com.factory.productmanager.model.entity.RadiographyApprovalType;
import com.factory.productmanager.service.RadiographyStampService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/radiography/stamps")
@RequiredArgsConstructor
public class RadiographyStampController {
    private final RadiographyStampService service;

    @GetMapping("/users/{id}")
    public Code get(@PathVariable UUID id, Authentication auth) {
        return service.getCode(id, auth.getName());
    }

    @PutMapping("/users/{id}")
    public Code set(@PathVariable UUID id, @Valid @RequestBody Code request, Authentication auth) {
        return service.setCode(id, request, auth.getName());
    }

    @GetMapping("/{pieceId}/candidates")
    public List<Candidate> candidates(@PathVariable UUID pieceId, Authentication auth) {
        return service.candidates(pieceId, auth.getName());
    }

    @PostMapping("/{pieceId}/lines/{id}")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void decide(@PathVariable UUID pieceId, @PathVariable UUID id,
                       @Valid @RequestBody Decision request, Authentication auth) {
        service.decide(pieceId, id, request, auth.getName());
    }

    @DeleteMapping("/{pieceId}/reports/{id}/{type}")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void removeStamp(@PathVariable UUID pieceId, @PathVariable UUID id,
                            @PathVariable RadiographyApprovalType type, Authentication auth) {
        service.removeStamp(pieceId, id, type, auth.getName());
    }

    @PostMapping("/{pieceId}/reports/{id}/{type}")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void stamp(@PathVariable UUID pieceId, @PathVariable UUID id,
                      @PathVariable RadiographyApprovalType type, Authentication auth) {
        service.stamp(pieceId, id, type, auth.getName());
    }
}
