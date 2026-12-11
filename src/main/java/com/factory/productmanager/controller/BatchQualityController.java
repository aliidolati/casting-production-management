package com.factory.productmanager.controller;

import com.factory.productmanager.service.BatchQualityService;
import com.factory.productmanager.service.MechanicalSimilarityService;
import com.factory.productmanager.security.PermissionChecker;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.format.annotation.DateTimeFormat;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/batch-quality")
@PreAuthorize("@permissionChecker.has(authentication, 'VIEW_DASHBOARD')")
@RequiredArgsConstructor
public class BatchQualityController {
    private final BatchQualityService service;
    private final PermissionChecker permissionChecker;
    @GetMapping
    public BatchQualityService.Result report(
            @RequestParam(defaultValue="FIRST") MechanicalSimilarityService.Basis basis,
            @RequestParam(required=false) String project,
            @RequestParam(required=false) String part,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue="true") boolean archived,
            Authentication authentication){
        return service.report(basis,project,part,from,to,archived,permissionChecker.has(authentication,"VIEW_SPECTROMETRY"));
    }
}
