package com.factory.productmanager.controller;

import com.factory.productmanager.service.MechanicalSimilarityService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.format.annotation.DateTimeFormat;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/mechanical-similarity")
@RequiredArgsConstructor
@PreAuthorize("@permissionChecker.has(authentication, 'VIEW_DASHBOARD')")
public class MechanicalSimilarityController {
    private final MechanicalSimilarityService service;
    @GetMapping
    public MechanicalSimilarityService.Result report(
            @RequestParam(defaultValue="FIRST") MechanicalSimilarityService.Basis basis,
            @RequestParam(required=false) String project,
            @RequestParam(required=false) String part,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue="true") boolean archived,
            @RequestParam(defaultValue="false") boolean hb) {
        return service.load(basis,project,part,from,to,archived,hb);
    }
}
