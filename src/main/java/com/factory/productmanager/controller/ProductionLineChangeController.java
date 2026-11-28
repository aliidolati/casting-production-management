package com.factory.productmanager.controller;

import com.factory.productmanager.model.dto.PageResponse;
import com.factory.productmanager.model.dto.ProductionLineChangeDto;
import com.factory.productmanager.service.ProductionLineChangeService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/projects/{projectId}/production-line-changes")
public class ProductionLineChangeController {
    private static final String MANAGE = "@permissionChecker.has(authentication, 'MANAGE_PRODUCTION_LINE_CHANGES')";

    private final ProductionLineChangeService service;

    @GetMapping
    public PageResponse<ProductionLineChangeDto.Row> list(@PathVariable UUID projectId,
                                                        @RequestParam(defaultValue = "0") int page,
                                                        @RequestParam(defaultValue = "25") int size) {
        return service.list(projectId, page, size);
    }

    @GetMapping("/options")
    @PreAuthorize(MANAGE)
    public ProductionLineChangeDto.Options options(@PathVariable UUID projectId) {
        return service.options(projectId);
    }

    @PostMapping
    @PreAuthorize(MANAGE)
    @ResponseStatus(HttpStatus.CREATED)
    public ProductionLineChangeDto.Row create(@PathVariable UUID projectId,
                                              @Valid @RequestBody ProductionLineChangeDto.Input input) {
        return service.create(projectId, input);
    }

    @PutMapping("/{id}")
    @PreAuthorize(MANAGE)
    public ProductionLineChangeDto.Row update(@PathVariable UUID projectId, @PathVariable UUID id,
                                              @Valid @RequestBody ProductionLineChangeDto.Update update) {
        return service.update(projectId, id, update);
    }
}
