package com.factory.productmanager.controller;

import com.factory.productmanager.model.dto.PageResponse;
import com.factory.productmanager.service.aging.AgingAnalysisService;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.util.UUID;

import static com.factory.productmanager.model.dto.AgingAnalysisDto.*;

@RestController
@RequestMapping("/api/aging-analysis")
@PreAuthorize("@permissionChecker.has(authentication, 'VIEW_AGING_ANALYSIS')")
@RequiredArgsConstructor
public class AgingAnalysisController {
    private final AgingAnalysisService service;

    @GetMapping("/options")
    public Options options() {
        return service.options();
    }

    @GetMapping("/summary")
    public Summary summary(@Valid @ModelAttribute Filters filters, @RequestParam(defaultValue = "50") int size,
                           @RequestParam(defaultValue = "DATE") Sort sort, @RequestParam(defaultValue = "false") boolean ascending) {
        return service.summary(filters, size, sort, ascending);
    }

    @GetMapping("/rows")
    public PageResponse<Row> rows(@Valid @ModelAttribute Filters filters, @RequestParam(defaultValue = "0") int page,
                                  @RequestParam(defaultValue = "50") int size, @RequestParam(defaultValue = "DATE") Sort sort,
                                  @RequestParam(defaultValue = "false") boolean ascending,
                                  @RequestParam(defaultValue = "false") boolean measuredOnly) {
        return service.rows(filters, page, size, sort, ascending, measuredOnly);
    }

    @GetMapping("/rows/{operationId}")
    public Row detail(@Valid @ModelAttribute Filters filters, @PathVariable UUID operationId) {
        return service.detail(filters, operationId);
    }

    @GetMapping("/csv")
    public void csv(@Valid @ModelAttribute Filters filters, @RequestParam(defaultValue = "DATE") Sort sort,
                    @RequestParam(defaultValue = "false") boolean ascending, HttpServletResponse response) throws IOException {
        response.setContentType("text/csv;charset=UTF-8");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"aging-analysis.csv\"");
        service.csv(response.getOutputStream(), filters, sort, ascending);
    }
}
