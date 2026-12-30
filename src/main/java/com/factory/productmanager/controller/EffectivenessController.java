package com.factory.productmanager.controller;

import com.factory.productmanager.model.dto.Effectiveness.*;
import com.factory.productmanager.model.dto.PageResponse;
import com.factory.productmanager.model.dto.ProductionLineChangeDto.*;
import com.factory.productmanager.service.EffectivenessService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api")
public class EffectivenessController {
    private static final String VIEW = "@permissionChecker.has(authentication, 'VIEW_DASHBOARD')";
    private static final String PATH = "/projects/{project}/production-line-changes/{id}/effectiveness";
    private final EffectivenessService service;

    @GetMapping("/change-effectiveness")
    @PreAuthorize(VIEW)
    public PageResponse<Entry> index(@RequestParam(defaultValue = "") String query,
                                     @RequestParam(defaultValue = "0") int page) {
        return service.index(query, page);
    }

    @GetMapping(PATH)
    @PreAuthorize(VIEW)
    public Report get(@PathVariable UUID project, @PathVariable UUID id,
                      @RequestParam(required = false) Integer count, @RequestParam(required = false) Integer days,
                      @RequestParam(required = false) List<Integer> numbers,
                      @RequestParam(defaultValue = "false") boolean match) {
        return service.report(project, id, count, days, numbers, match);
    }

    @PutMapping(PATH)
    @PreAuthorize(VIEW + " and @permissionChecker.has(authentication, 'MANAGE_PRODUCTION_LINE_CHANGES')")
    public Review decide(@PathVariable UUID project, @PathVariable UUID id,
                         @Valid @RequestBody Verdict input, Authentication actor) {
        return service.decide(project, id, input, actor.getName());
    }
}
